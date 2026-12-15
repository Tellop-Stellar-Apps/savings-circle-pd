//! Circle: a savings circle, the Turkish "altın günü", run by rules that this
//! contract keeps for everyone.
//!
//! How it goes: wallets join until every place is taken, and the joining order
//! is the payout order. The organizer starts the circle. In each round every
//! member pays the same contribution in test XLM into the circle. When all have
//! paid, the whole pot goes to the member whose turn it is, and the next round
//! begins. After the last round the circle is complete: each member got the pot
//! once.
//!
//! When a member does not pay in time: a round's time runs from the call that
//! begins it. Once that time is up and a payment is still missing, anyone may
//! close the round, and the circle ends. Each member who paid in that round then
//! takes that payment back. Until someone closes the round, a late payment still
//! counts. A round that every member paid is never closed: it pays its pot. So
//! the circle's money always has a way out.
//!
//! That way out holds because test XLM can always be delivered to a wallet. A
//! circle changed to move another coin, one that a wallet must first accept or
//! that its issuer can freeze, needs an exit of its own: if such a coin refuses
//! to deliver a fully paid pot, nothing here frees that round.
//!
//! What an early end does not give back: payments of earlier rounds. Those pots
//! went to the members whose turn came first.
//!
//! Why the pot has its own call (`pay_out`) instead of leaving with the last
//! payment: a wallet signs for the records that the network's trial run of its
//! call touched. If the last payment also sent the pot, a member whose trial run
//! was not the last payment, but whose real run was, would be refused. With its
//! own call, every call touches the same records each time. `pay_out` needs no
//! signature, so nobody can hold a pot back.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env, Vec,
};
use stellar_access::ownable;
use stellar_macros::only_owner;

#[cfg(test)]
mod test;

/// The smallest and largest contribution, in whole test XLM. The member in the
/// last place pays in every round before the pot comes: at most 12 times 500,
/// which the 10,000 free test XLM of a new wallet covers.
pub const LOWEST_CONTRIBUTION: u32 = 1;
pub const HIGHEST_CONTRIBUTION: u32 = 500;
/// The fewest and the most members a circle takes.
pub const FEWEST_MEMBERS: u32 = 2;
pub const MOST_MEMBERS: u32 = 12;
/// The shortest and longest round, in days. Twelve rounds of a week still fit
/// between two clearings of the test network.
pub const SHORTEST_ROUND_DAYS: u32 = 1;
pub const LONGEST_ROUND_DAYS: u32 = 7;
/// The test money's smallest units in one whole test XLM.
const UNITS_PER_XLM: i128 = 10_000_000;
const SECONDS_PER_DAY: u64 = 86_400;
/// About 30 days of ledgers: how long the records stay alive after each change.
const KEEP_ALIVE: u32 = 30 * 17_280;
/// The records are topped up once they have 29 days or fewer left.
const KEEP_ALIVE_BELOW: u32 = KEEP_ALIVE - 17_280;

/// Every refusal this contract makes, numbered from 900 so that none reads as
/// the test money's or OpenZeppelin's.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The constructor's contribution is not from 1 to 500 test XLM.
    ContributionOutOfRange = 900,
    /// The constructor's member count is not from 2 to 12.
    MemberCountOutOfRange = 901,
    /// The constructor's round length is not from 1 to 7 days.
    RoundDaysOutOfRange = 902,
    /// The circle has started: nobody joins now, and it starts only once.
    AlreadyStarted = 903,
    /// Every place is taken.
    CircleFull = 904,
    /// This wallet already has a place.
    AlreadyMember = 905,
    /// The circle cannot start while a place is free.
    PlacesStillFree = 906,
    /// No round is running: the circle has not started, or it is over.
    NotRunning = 907,
    /// This wallet has no place in the circle.
    NotAMember = 908,
    /// This member already paid in this round.
    AlreadyPaid = 909,
    /// The member has less test XLM than the contribution.
    NotEnoughTestMoney = 910,
    /// The pot cannot go out while a payment is missing.
    PaymentsMissing = 911,
    /// The round's time is not up yet, so it cannot be closed.
    RoundStillOpen = 912,
    /// Every member paid in this round: it pays its pot and is never closed.
    EveryonePaid = 913,
    /// Nothing is taken back unless the circle ended early.
    NotEnded = 914,
    /// This member did not pay in the closed round, or took the payment back already.
    NothingToTakeBack = 915,
}

// Each key carries the app's own word, so none is one of OpenZeppelin's. All of
// them live in the contract's one instance record.
#[contracttype]
#[derive(Clone)]
enum DataKey {
    CircleRules,
    CircleProgress,
    CircleMembers,
}

/// Where the circle is.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Stage {
    /// Wallets are joining. No money is in the circle yet.
    Joining,
    /// Rounds are running.
    Running,
    /// Every round paid its pot: each member got the pot once.
    Complete,
    /// A round was closed with a payment missing: the circle ended early.
    Ended,
}

/// One member, in the list that is both the joining order and the payout order.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Member {
    pub wallet: Address,
    /// Paid in the round that is running, or in the closed round once the circle ended early.
    pub paid: bool,
    /// Took that payment back after the circle ended early.
    pub taken_back: bool,
}

/// The rules, fixed when the contract is published.
#[contracttype]
#[derive(Clone)]
struct Rules {
    pub money_contract: Address,
    /// What each member pays in each round, in the test money's smallest units.
    pub contribution: i128,
    pub member_count: u32,
    pub round_days: u32,
}

/// What changes as the circle goes on.
#[contracttype]
#[derive(Clone)]
struct Progress {
    pub stage: Stage,
    /// 0 while joining, then 1 to the member count.
    pub round: u32,
    /// When the round's time is up, in seconds. 0 while joining.
    pub round_ends: u64,
}

/// The whole circle, as the page shows it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CircleView {
    /// The wallet that starts the circle.
    pub organizer: Address,
    pub money_contract: Address,
    /// What each member pays in each round, in the test money's smallest units (10,000,000 in one test XLM).
    pub contribution: i128,
    pub member_count: u32,
    pub round_days: u32,
    pub stage: Stage,
    /// 0 while joining, then 1 to the member count. The member whose turn it is: `members[round - 1]`.
    pub round: u32,
    /// When the round's time is up, in seconds. 0 while joining.
    pub round_ends: u64,
    /// The network's own clock at this reading, in seconds.
    pub time_now: u64,
    /// In joining order, which is the payout order.
    pub members: Vec<Member>,
}

#[contract]
pub struct Circle;

fn rules(e: &Env) -> Rules {
    e.storage().instance().get(&DataKey::CircleRules).unwrap()
}

fn progress(e: &Env) -> Progress {
    e.storage().instance().get(&DataKey::CircleProgress).unwrap()
}

fn members(e: &Env) -> Vec<Member> {
    e.storage().instance().get(&DataKey::CircleMembers).unwrap()
}

fn save_progress(e: &Env, progress: &Progress) {
    e.storage().instance().set(&DataKey::CircleProgress, progress);
    keep_alive(e);
}

fn save_members(e: &Env, members: &Vec<Member>) {
    e.storage().instance().set(&DataKey::CircleMembers, members);
    keep_alive(e);
}

fn keep_alive(e: &Env) {
    e.storage().instance().extend_ttl(KEEP_ALIVE_BELOW, KEEP_ALIVE);
}

/// Where `wallet` is in the list, counted from 0, if it has a place.
fn place_of(members: &Vec<Member>, wallet: &Address) -> Option<u32> {
    (0..members.len()).find(|at| members.get_unchecked(*at).wallet == *wallet)
}

fn everyone_paid(members: &Vec<Member>) -> bool {
    members.iter().all(|member| member.paid)
}

/// When a round that begins now is over.
fn round_end_from_now(e: &Env, round_days: u32) -> u64 {
    e.ledger().timestamp() + u64::from(round_days) * SECONDS_PER_DAY
}

#[contractimpl]
impl Circle {
    /// Runs once, when the contract is published: checks and stores the organizer, the test money's contract, the contribution (whole test XLM, 1 to 500), the member count (2 to 12) and a round's length (1 to 7 days).
    pub fn __constructor(
        e: &Env,
        organizer: Address,
        money_contract: Address,
        contribution: u32,
        member_count: u32,
        round_days: u32,
    ) {
        if !(LOWEST_CONTRIBUTION..=HIGHEST_CONTRIBUTION).contains(&contribution) {
            panic_with_error!(e, Error::ContributionOutOfRange);
        }
        if !(FEWEST_MEMBERS..=MOST_MEMBERS).contains(&member_count) {
            panic_with_error!(e, Error::MemberCountOutOfRange);
        }
        if !(SHORTEST_ROUND_DAYS..=LONGEST_ROUND_DAYS).contains(&round_days) {
            panic_with_error!(e, Error::RoundDaysOutOfRange);
        }
        ownable::set_owner(e, &organizer);
        let rules = Rules {
            money_contract,
            contribution: i128::from(contribution) * UNITS_PER_XLM,
            member_count,
            round_days,
        };
        e.storage().instance().set(&DataKey::CircleRules, &rules);
        save_progress(e, &Progress { stage: Stage::Joining, round: 0, round_ends: 0 });
        save_members(e, &Vec::new(e));
    }

    /// The wallet itself, signing this call: takes the next free place. The joining order is the payout order, and no money moves yet.
    pub fn join(e: &Env, member: Address) -> Result<(), Error> {
        member.require_auth();
        if progress(e).stage != Stage::Joining {
            return Err(Error::AlreadyStarted);
        }
        let mut members = members(e);
        if place_of(&members, &member).is_some() {
            return Err(Error::AlreadyMember);
        }
        if members.len() >= rules(e).member_count {
            return Err(Error::CircleFull);
        }
        members.push_back(Member { wallet: member, paid: false, taken_back: false });
        save_members(e, &members);
        Ok(())
    }

    /// The organizer only, once every place is taken: starts round 1, whose time runs from this call.
    #[only_owner]
    pub fn start(e: &Env) -> Result<(), Error> {
        let mut progress = progress(e);
        if progress.stage != Stage::Joining {
            return Err(Error::AlreadyStarted);
        }
        let rules = rules(e);
        if members(e).len() < rules.member_count {
            return Err(Error::PlacesStillFree);
        }
        progress.stage = Stage::Running;
        progress.round = 1;
        progress.round_ends = round_end_from_now(e, rules.round_days);
        save_progress(e, &progress);
        Ok(())
    }

    /// A member only, signing this call: pays this round's contribution in test XLM into the circle, once in each round.
    pub fn pay(e: &Env, member: Address) -> Result<(), Error> {
        member.require_auth();
        if progress(e).stage != Stage::Running {
            return Err(Error::NotRunning);
        }
        let mut members = members(e);
        let at = place_of(&members, &member).ok_or(Error::NotAMember)?;
        let mut place = members.get_unchecked(at);
        if place.paid {
            return Err(Error::AlreadyPaid);
        }
        let rules = rules(e);
        let money = token::TokenClient::new(e, &rules.money_contract);
        if money.balance(&member) < rules.contribution {
            return Err(Error::NotEnoughTestMoney);
        }
        place.paid = true;
        members.set(at, place);
        save_members(e, &members);
        money.transfer(&member, &e.current_contract_address(), &rules.contribution);
        Ok(())
    }

    /// Anyone, once every member has paid in this round: sends the whole pot to the member whose turn it is and begins the next round; after the last round the circle is complete.
    pub fn pay_out(e: &Env) -> Result<(), Error> {
        let mut progress = progress(e);
        if progress.stage != Stage::Running {
            return Err(Error::NotRunning);
        }
        let mut members = members(e);
        if !everyone_paid(&members) {
            return Err(Error::PaymentsMissing);
        }
        let rules = rules(e);
        let receiver = members.get_unchecked(progress.round - 1).wallet;
        let pot = rules.contribution * i128::from(rules.member_count);
        // The next round begins with nobody marked as paid.
        for at in 0..members.len() {
            let mut place = members.get_unchecked(at);
            place.paid = false;
            members.set(at, place);
        }
        if progress.round == rules.member_count {
            progress.stage = Stage::Complete;
        } else {
            progress.round += 1;
            progress.round_ends = round_end_from_now(e, rules.round_days);
        }
        save_members(e, &members);
        save_progress(e, &progress);
        token::TokenClient::new(e, &rules.money_contract).transfer(&e.current_contract_address(), &receiver, &pot);
        Ok(())
    }

    /// Anyone, once the round's time is up and a payment is still missing: ends the circle, so that each member who paid in this round can take that payment back.
    pub fn close_round(e: &Env) -> Result<(), Error> {
        let mut progress = progress(e);
        if progress.stage != Stage::Running {
            return Err(Error::NotRunning);
        }
        if everyone_paid(&members(e)) {
            return Err(Error::EveryonePaid);
        }
        if e.ledger().timestamp() < progress.round_ends {
            return Err(Error::RoundStillOpen);
        }
        progress.stage = Stage::Ended;
        save_progress(e, &progress);
        Ok(())
    }

    /// A member only, signing this call, after the circle ended early: takes back what they paid in the closed round, once.
    pub fn take_back(e: &Env, member: Address) -> Result<(), Error> {
        member.require_auth();
        if progress(e).stage != Stage::Ended {
            return Err(Error::NotEnded);
        }
        let mut members = members(e);
        let at = place_of(&members, &member).ok_or(Error::NotAMember)?;
        let mut place = members.get_unchecked(at);
        if !place.paid || place.taken_back {
            return Err(Error::NothingToTakeBack);
        }
        place.taken_back = true;
        members.set(at, place);
        save_members(e, &members);
        let rules = rules(e);
        token::TokenClient::new(e, &rules.money_contract).transfer(&e.current_contract_address(), &member, &rules.contribution);
        Ok(())
    }

    /// Anyone: the whole circle, with its rules, its stage, its round, the members in order and who has paid.
    pub fn circle(e: &Env) -> CircleView {
        let rules = rules(e);
        let progress = progress(e);
        CircleView {
            organizer: ownable::get_owner(e).unwrap(),
            money_contract: rules.money_contract,
            contribution: rules.contribution,
            member_count: rules.member_count,
            round_days: rules.round_days,
            stage: progress.stage,
            round: progress.round,
            round_ends: progress.round_ends,
            time_now: e.ledger().timestamp(),
            members: members(e),
        }
    }
}
