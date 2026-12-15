//! Tests for the savings circle, in the order a circle lives: its rules when
//! it is published, joining, the start, paying, the pot, a round that is not
//! paid in time, taking a payment back, and keeping the records alive.
//!
//! Each call has its ordinary use, each refusal, a caller who may not, and each
//! limit exactly on it and one on each side. Test money that goes in and out is
//! counted to its smallest unit.
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{
        storage::Instance as _, Address as _, EnvTestConfig, Ledger as _, MockAuth, MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
    Env, IntoVal,
};
use std::vec::Vec as StdVec;

/// One whole test XLM, in the test money's smallest units.
const XLM: i128 = 10_000_000;
const DAY: u64 = 86_400;
/// The clock when a test begins, in seconds.
const BEGIN: u64 = 1_800_000_000;
/// The free test XLM that the test network gives a new wallet, once.
const ONE_GRANT: i128 = 10_000 * XLM;
/// The ledgers of one day: the records' time is counted in them.
const DAY_OF_LEDGERS: u32 = 17_280;

/// A test environment that writes no snapshot files.
fn new_env() -> Env {
    Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    })
}

/// A published circle on a registered asset contract that stands in for the
/// test money, every signature mocked unless a test says otherwise.
struct Scene {
    e: Env,
    id: Address,
    circle: CircleClient<'static>,
    money: Address,
    organizer: Address,
}

impl Scene {
    fn new(contribution: u32, member_count: u32, round_days: u32) -> Scene {
        let e = new_env();
        e.ledger().set_timestamp(BEGIN);
        let organizer = Address::generate(&e);
        let issuer = Address::generate(&e);
        let money = e.register_stellar_asset_contract_v2(issuer).address();
        // Registered first: a constructor that asked for a signature fails here, as at publish.
        let id = e.register(
            Circle,
            CircleArgs::__constructor(&organizer, &money, &contribution, &member_count, &round_days),
        );
        e.mock_all_auths();
        let circle = CircleClient::new(&e, &id);
        Scene { e, id, circle, money, organizer }
    }

    /// A circle of `member_count` wallets holding `units` each, all joined in order, and started.
    fn started(contribution: u32, member_count: u32, round_days: u32, units: i128) -> (Scene, StdVec<Address>) {
        let s = Scene::new(contribution, member_count, round_days);
        let members = s.join_all(member_count, units);
        s.circle.start();
        (s, members)
    }

    /// A new wallet with `units` of test money (in its smallest units).
    fn wallet(&self, units: i128) -> Address {
        let who = Address::generate(&self.e);
        if units > 0 {
            StellarAssetClient::new(&self.e, &self.money).mint(&who, &units);
        }
        who
    }

    /// `count` new wallets holding `units` each, joined in this order.
    fn join_all(&self, count: u32, units: i128) -> StdVec<Address> {
        (0..count)
            .map(|_| {
                let member = self.wallet(units);
                self.circle.join(&member);
                member
            })
            .collect()
    }

    fn pay_all(&self, members: &[Address]) {
        for member in members {
            self.circle.pay(member);
        }
    }

    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.e, &self.money).balance(who)
    }

    /// The test money the circle itself holds.
    fn held(&self) -> i128 {
        self.balance(&self.id)
    }

    /// Everything these wallets and the circle hold together.
    fn all_money(&self, wallets: &[Address]) -> i128 {
        wallets.iter().map(|wallet| self.balance(wallet)).sum::<i128>() + self.held()
    }

    fn set_time(&self, seconds: u64) {
        self.e.ledger().set_timestamp(seconds);
    }

    fn wallets(&self) -> StdVec<Address> {
        self.circle.circle().members.iter().map(|member| member.wallet).collect()
    }

    /// Who is marked as paid, in joining order.
    fn paid(&self) -> StdVec<bool> {
        self.circle.circle().members.iter().map(|member| member.paid).collect()
    }

    /// Who took a payment back, in joining order.
    fn taken_back(&self) -> StdVec<bool> {
        self.circle.circle().members.iter().map(|member| member.taken_back).collect()
    }

    /// The circle's call `call` with `args`, as a wallet signs it, with the calls under it.
    fn asked<'a>(
        &'a self,
        call: &'a str,
        args: soroban_sdk::Vec<soroban_sdk::Val>,
        under: &'a [MockAuthInvoke<'a>],
    ) -> MockAuthInvoke<'a> {
        MockAuthInvoke { contract: &self.id, fn_name: call, args, sub_invokes: under }
    }
}

// ---------------------------------------------------------------------------
// The rules, when the contract is published
// ---------------------------------------------------------------------------

#[test]
fn a_new_circle_keeps_its_rules_and_waits_for_members() {
    let s = Scene::new(10, 3, 7);
    assert_eq!(
        s.circle.circle(),
        CircleView {
            organizer: s.organizer.clone(),
            money_contract: s.money.clone(),
            contribution: 10 * XLM,
            member_count: 3,
            round_days: 7,
            stage: Stage::Joining,
            round: 0,
            round_ends: 0,
            time_now: BEGIN,
            members: Vec::new(&s.e),
        }
    );
    assert_eq!(s.held(), 0, "publishing moves no money");
}

#[test]
fn the_rules_are_accepted_exactly_on_each_limit() {
    for (contribution, member_count, round_days) in [(1, 2, 1), (500, 12, 7)] {
        let view = Scene::new(contribution, member_count, round_days).circle.circle();
        assert_eq!(view.contribution, i128::from(contribution) * XLM);
        assert_eq!(view.member_count, member_count);
        assert_eq!(view.round_days, round_days);
    }
}

#[test]
#[should_panic(expected = "Error(Contract, #900)")]
fn a_contribution_of_nothing_is_refused() {
    Scene::new(0, 3, 7);
}

#[test]
#[should_panic(expected = "Error(Contract, #900)")]
fn a_contribution_over_five_hundred_test_xlm_is_refused() {
    Scene::new(501, 3, 7);
}

#[test]
#[should_panic(expected = "Error(Contract, #901)")]
fn a_circle_of_one_is_refused() {
    Scene::new(10, 1, 7);
}

#[test]
#[should_panic(expected = "Error(Contract, #901)")]
fn a_circle_of_thirteen_is_refused() {
    Scene::new(10, 13, 7);
}

#[test]
#[should_panic(expected = "Error(Contract, #902)")]
fn a_round_of_no_days_is_refused() {
    Scene::new(10, 3, 0);
}

#[test]
#[should_panic(expected = "Error(Contract, #902)")]
fn a_round_of_eight_days_is_refused() {
    Scene::new(10, 3, 8);
}

// ---------------------------------------------------------------------------
// Joining
// ---------------------------------------------------------------------------

#[test]
fn wallets_join_in_order_and_that_is_the_payout_order() {
    let s = Scene::new(10, 3, 7);
    let members = s.join_all(3, 50 * XLM);
    assert_eq!(s.wallets(), members);
    assert_eq!(s.paid(), [false, false, false]);
    let view = s.circle.circle();
    assert_eq!((view.stage, view.round, view.round_ends), (Stage::Joining, 0, 0));
    // Joining is free.
    assert_eq!(s.held(), 0);
    for member in &members {
        assert_eq!(s.balance(member), 50 * XLM);
    }
}

#[test]
fn a_wallet_takes_only_one_place() {
    let s = Scene::new(10, 3, 7);
    let member = s.wallet(0);
    s.circle.join(&member);
    assert_eq!(s.circle.try_join(&member), Err(Ok(Error::AlreadyMember)));
    assert_eq!(s.wallets(), [member]);
}

#[test]
fn the_last_place_is_taken_and_none_after_it() {
    let s = Scene::new(10, 2, 7);
    let members = s.join_all(2, 0);
    let late = s.wallet(0);
    assert_eq!(s.circle.try_join(&late), Err(Ok(Error::CircleFull)));
    // A member of a full circle is told that they have a place, not that it is full.
    assert_eq!(s.circle.try_join(&members[0]), Err(Ok(Error::AlreadyMember)));
    assert_eq!(s.wallets(), members);
}

#[test]
fn nobody_joins_after_the_start() {
    let (s, members) = Scene::started(10, 2, 7, 50 * XLM);
    assert_eq!(s.circle.try_join(&s.wallet(0)), Err(Ok(Error::AlreadyStarted)));
    assert_eq!(s.circle.try_join(&members[0]), Err(Ok(Error::AlreadyStarted)));
    assert_eq!(s.wallets(), members);
}

#[test]
fn only_the_wallet_itself_takes_a_place() {
    let s = Scene::new(10, 3, 7);
    let member = s.wallet(0);
    let stranger = s.wallet(0);
    s.e.set_auths(&[]);

    // Nobody signed.
    assert!(s.circle.try_join(&member).is_err());
    // A stranger signed a call that names the member.
    let call = s.asked("join", (&member,).into_val(&s.e), &[]);
    assert!(s.circle.mock_auths(&[MockAuth { address: &stranger, invoke: &call }]).try_join(&member).is_err());
    assert_eq!(s.wallets(), []);

    // The member signs.
    let call = s.asked("join", (&member,).into_val(&s.e), &[]);
    s.circle.mock_auths(&[MockAuth { address: &member, invoke: &call }]).join(&member);
    assert_eq!(s.wallets(), [member]);
}

// ---------------------------------------------------------------------------
// The start
// ---------------------------------------------------------------------------

#[test]
fn the_organizer_starts_a_full_circle_and_round_one_has_its_time() {
    for round_days in [1u32, 7] {
        let s = Scene::new(10, 3, round_days);
        s.join_all(3, 0);
        s.set_time(BEGIN + 500);
        s.circle.start();
        let view = s.circle.circle();
        assert_eq!(view.stage, Stage::Running);
        assert_eq!(view.round, 1);
        assert_eq!(view.round_ends, BEGIN + 500 + u64::from(round_days) * DAY);
        assert_eq!(view.time_now, BEGIN + 500);
    }
}

#[test]
fn the_circle_does_not_start_while_a_place_is_free() {
    let s = Scene::new(10, 3, 7);
    assert_eq!(s.circle.try_start(), Err(Ok(Error::PlacesStillFree)));
    s.join_all(2, 0);
    // One place short.
    assert_eq!(s.circle.try_start(), Err(Ok(Error::PlacesStillFree)));
    assert_eq!(s.circle.circle().stage, Stage::Joining);
    // Exactly full.
    s.join_all(1, 0);
    s.circle.start();
    assert_eq!(s.circle.circle().stage, Stage::Running);
}

#[test]
fn the_circle_starts_only_once() {
    let (s, _) = Scene::started(10, 2, 7, 0);
    let first_end = s.circle.circle().round_ends;
    s.set_time(BEGIN + DAY);
    assert_eq!(s.circle.try_start(), Err(Ok(Error::AlreadyStarted)));
    assert_eq!(s.circle.circle().round_ends, first_end, "a second start moves no deadline");
}

#[test]
fn only_the_organizer_starts() {
    let s = Scene::new(10, 2, 7);
    let members = s.join_all(2, 0);
    s.e.set_auths(&[]);

    // Nobody signed.
    assert!(s.circle.try_start().is_err());
    // A member signed: a member is not the organizer.
    let call = s.asked("start", ().into_val(&s.e), &[]);
    assert!(s.circle.mock_auths(&[MockAuth { address: &members[0], invoke: &call }]).try_start().is_err());
    assert_eq!(s.circle.circle().stage, Stage::Joining);

    // The organizer signs.
    let call = s.asked("start", ().into_val(&s.e), &[]);
    s.circle.mock_auths(&[MockAuth { address: &s.organizer, invoke: &call }]).start();
    assert_eq!(s.circle.circle().stage, Stage::Running);
}

// ---------------------------------------------------------------------------
// Paying
// ---------------------------------------------------------------------------

#[test]
fn a_member_pays_the_contribution_into_the_circle() {
    let (s, members) = Scene::started(10, 3, 7, 50 * XLM);
    s.circle.pay(&members[1]);
    assert_eq!(s.balance(&members[1]), 40 * XLM);
    assert_eq!(s.held(), 10 * XLM);
    assert_eq!(s.paid(), [false, true, false]);
    assert_eq!(s.all_money(&members), 150 * XLM);
    // The round and its time do not move with a payment.
    let view = s.circle.circle();
    assert_eq!((view.stage, view.round, view.round_ends), (Stage::Running, 1, BEGIN + 7 * DAY));
}

#[test]
fn a_member_pays_once_in_a_round_and_again_in_the_next() {
    let (s, members) = Scene::started(10, 2, 7, 50 * XLM);
    s.circle.pay(&members[0]);
    assert_eq!(s.circle.try_pay(&members[0]), Err(Ok(Error::AlreadyPaid)));
    assert_eq!(s.balance(&members[0]), 40 * XLM, "the second try took nothing");
    s.circle.pay(&members[1]);
    s.circle.pay_out();
    // Round 2: the same member pays again.
    s.circle.pay(&members[0]);
    assert_eq!(s.paid(), [true, false]);
}

#[test]
fn a_wallet_with_no_place_cannot_pay() {
    let (s, _) = Scene::started(10, 2, 7, 50 * XLM);
    let stranger = s.wallet(50 * XLM);
    assert_eq!(s.circle.try_pay(&stranger), Err(Ok(Error::NotAMember)));
    assert_eq!(s.circle.try_pay(&s.organizer), Err(Ok(Error::NotAMember)), "the organizer has no place unless they joined");
    assert_eq!(s.balance(&stranger), 50 * XLM);
    assert_eq!(s.held(), 0);
    assert_eq!(s.paid(), [false, false]);
}

#[test]
fn nobody_pays_before_the_start() {
    let s = Scene::new(10, 2, 7);
    let members = s.join_all(2, 50 * XLM);
    assert_eq!(s.circle.try_pay(&members[0]), Err(Ok(Error::NotRunning)));
    assert_eq!(s.held(), 0);
}

#[test]
fn a_member_needs_the_whole_contribution() {
    let s = Scene::new(10, 4, 7);
    let nothing = s.wallet(0);
    let short = s.wallet(10 * XLM - 1);
    let exact = s.wallet(10 * XLM);
    let over = s.wallet(10 * XLM + 1);
    for member in [&nothing, &short, &exact, &over] {
        s.circle.join(member);
    }
    s.circle.start();

    assert_eq!(s.circle.try_pay(&nothing), Err(Ok(Error::NotEnoughTestMoney)));
    // One unit short.
    assert_eq!(s.circle.try_pay(&short), Err(Ok(Error::NotEnoughTestMoney)));
    assert_eq!(s.balance(&short), 10 * XLM - 1);
    // Exactly the contribution.
    s.circle.pay(&exact);
    assert_eq!(s.balance(&exact), 0);
    // One unit more.
    s.circle.pay(&over);
    assert_eq!(s.balance(&over), 1);
    assert_eq!(s.paid(), [false, false, true, true]);
    assert_eq!(s.held(), 20 * XLM);
}

#[test]
fn only_the_member_pays_with_their_own_money() {
    let s = Scene::new(10, 2, 7);
    let members = s.join_all(2, 50 * XLM);
    s.circle.start();
    let member = &members[0];
    let stranger = &members[1];
    s.e.set_auths(&[]);

    // Nobody signed.
    assert!(s.circle.try_pay(member).is_err());
    // Another member signed a payment that names this member.
    let call = s.asked("pay", (member,).into_val(&s.e), &[]);
    assert!(s.circle.mock_auths(&[MockAuth { address: stranger, invoke: &call }]).try_pay(member).is_err());
    assert_eq!(s.balance(member), 50 * XLM);
    assert_eq!(s.held(), 0);
    assert_eq!(s.paid(), [false, false]);

    // The member signs the call, with the payment under it.
    let transfer = [MockAuthInvoke {
        contract: &s.money,
        fn_name: "transfer",
        args: (member, &s.id, 10 * XLM).into_val(&s.e),
        sub_invokes: &[],
    }];
    let call = s.asked("pay", (member,).into_val(&s.e), &transfer);
    s.circle.mock_auths(&[MockAuth { address: member, invoke: &call }]).pay(member);
    assert_eq!(s.balance(member), 40 * XLM);
    assert_eq!(s.held(), 10 * XLM);
    assert_eq!(s.paid(), [true, false]);
}

// ---------------------------------------------------------------------------
// The pot
// ---------------------------------------------------------------------------

#[test]
fn the_pot_waits_for_the_last_payment() {
    let (s, members) = Scene::started(10, 3, 7, 50 * XLM);
    assert_eq!(s.circle.try_pay_out(), Err(Ok(Error::PaymentsMissing)));
    s.circle.pay(&members[0]);
    s.circle.pay(&members[1]);
    // One payment short.
    assert_eq!(s.circle.try_pay_out(), Err(Ok(Error::PaymentsMissing)));
    assert_eq!(s.held(), 20 * XLM);
    assert_eq!(s.circle.circle().round, 1);
    // Every member paid.
    s.circle.pay(&members[2]);
    s.circle.pay_out();
    assert_eq!(s.held(), 0);
    assert_eq!(s.balance(&members[0]), 70 * XLM, "the first to join takes the first pot");
    assert_eq!(s.circle.circle().round, 2);
}

#[test]
fn each_round_pays_the_whole_pot_to_the_next_member_and_then_the_circle_is_complete() {
    // Each wallet starts with an uneven amount, so a lost unit would show.
    let start = 30 * XLM + 7;
    let (s, members) = Scene::started(10, 3, 7, start);
    for round in 1..=3u32 {
        assert_eq!(s.circle.circle().round, round);
        assert_eq!(s.paid(), [false, false, false]);
        s.pay_all(&members);
        assert_eq!(s.held(), 30 * XLM, "the pot is every member's contribution");
        assert_eq!(s.all_money(&members), 3 * start);
        s.circle.pay_out();
        assert_eq!(s.held(), 0, "the whole pot left");
        for (at, member) in members.iter().enumerate() {
            let paid_in = i128::from(round) * 10 * XLM;
            let taken_out = if (at as u32) < round { 30 * XLM } else { 0 };
            assert_eq!(s.balance(member), start - paid_in + taken_out);
        }
    }
    let view = s.circle.circle();
    assert_eq!(view.stage, Stage::Complete);
    assert_eq!(view.round, 3, "the last round stays named");
    assert_eq!(s.paid(), [false, false, false]);
    // Every member paid in three times and took one pot of three: all are where they began.
    for member in &members {
        assert_eq!(s.balance(member), start);
    }
}

#[test]
fn a_pot_leaves_the_circle_only_once() {
    let (s, members) = Scene::started(10, 3, 7, 50 * XLM);
    s.pay_all(&members);
    s.circle.pay_out();
    // Round 2 has begun with nobody marked as paid: a second call finds no pot.
    assert_eq!(s.circle.try_pay_out(), Err(Ok(Error::PaymentsMissing)));
    // Not even while the first payments of round 2 wait in the circle.
    s.circle.pay(&members[0]);
    s.circle.pay(&members[1]);
    assert_eq!(s.circle.try_pay_out(), Err(Ok(Error::PaymentsMissing)));
    assert_eq!(s.held(), 20 * XLM);
    assert_eq!(s.balance(&members[0]), 60 * XLM, "one pot of 30 came in, two payments of 10 went out");
}

#[test]
fn the_largest_circle_can_be_finished_by_wallets_that_hold_one_grant_of_free_test_xlm() {
    // The highest contribution with the most members. The member in the last
    // place pays in every round before the pot comes, so a wallet's free test
    // XLM must cover all of them, or the largest circle could never be finished.
    let contribution = i128::from(HIGHEST_CONTRIBUTION) * XLM;
    let pot = contribution * i128::from(MOST_MEMBERS);
    let (s, members) = Scene::started(HIGHEST_CONTRIBUTION, MOST_MEMBERS, 1, ONE_GRANT);
    let mut lowest = ONE_GRANT;
    for round in 1..=MOST_MEMBERS {
        s.pay_all(&members);
        lowest = members.iter().map(|member| s.balance(member)).fold(lowest, i128::min);
        assert_eq!(s.held(), pot);
        s.circle.pay_out();
        assert_eq!(s.held(), 0);
        assert_eq!(s.all_money(&members), i128::from(MOST_MEMBERS) * ONE_GRANT, "no unit is lost");
        let receiver = &members[(round - 1) as usize];
        assert_eq!(s.balance(receiver), ONE_GRANT - i128::from(round) * contribution + pot);
    }
    assert_eq!(s.circle.circle().stage, Stage::Complete);
    for member in &members {
        assert_eq!(s.balance(member), ONE_GRANT);
    }
    // Room is left for the 1 test XLM that every wallet keeps and for the network's small fees.
    assert!(lowest >= 1_000 * XLM, "a wallet ran down to {lowest} units");
}

#[test]
fn the_next_round_gets_its_own_time_from_the_moment_the_pot_goes_out() {
    let (s, members) = Scene::started(10, 3, 2, 50 * XLM);
    assert_eq!(s.circle.circle().round_ends, BEGIN + 2 * DAY);
    s.pay_all(&members);
    s.set_time(BEGIN + 3_600);
    s.circle.pay_out();
    let view = s.circle.circle();
    assert_eq!(view.round, 2);
    assert_eq!(view.round_ends, BEGIN + 3_600 + 2 * DAY);
}

#[test]
fn anyone_may_send_the_pot_and_it_needs_no_signature() {
    let (s, members) = Scene::started(10, 2, 7, 50 * XLM);
    s.pay_all(&members);
    // No signature of any kind from here on.
    s.e.set_auths(&[]);
    s.circle.pay_out();
    assert_eq!(s.balance(&members[0]), 60 * XLM, "the pot goes to the member whose turn it is, whoever asks");
    assert_eq!(s.held(), 0);
}

#[test]
fn a_fully_paid_round_pays_out_even_after_its_time() {
    let (s, members) = Scene::started(10, 2, 1, 50 * XLM);
    s.pay_all(&members);
    s.set_time(BEGIN + 30 * DAY);
    s.circle.pay_out();
    assert_eq!(s.balance(&members[0]), 60 * XLM);
    assert_eq!(s.circle.circle().round_ends, BEGIN + 31 * DAY);
}

#[test]
fn a_complete_circle_takes_nothing_more() {
    let (s, members) = Scene::started(10, 2, 7, 50 * XLM);
    for _ in 0..2 {
        s.pay_all(&members);
        s.circle.pay_out();
    }
    assert_eq!(s.circle.circle().stage, Stage::Complete);
    s.set_time(BEGIN + 30 * DAY);
    assert_eq!(s.circle.try_pay(&members[0]), Err(Ok(Error::NotRunning)));
    assert_eq!(s.circle.try_pay_out(), Err(Ok(Error::NotRunning)));
    assert_eq!(s.circle.try_close_round(), Err(Ok(Error::NotRunning)));
    assert_eq!(s.circle.try_take_back(&members[0]), Err(Ok(Error::NotEnded)));
    assert_eq!(s.circle.try_join(&s.wallet(0)), Err(Ok(Error::AlreadyStarted)));
    assert_eq!(s.circle.try_start(), Err(Ok(Error::AlreadyStarted)));
    assert_eq!(s.held(), 0);
    assert_eq!(s.all_money(&members), 100 * XLM);
}

// ---------------------------------------------------------------------------
// A round that is not paid in time
// ---------------------------------------------------------------------------

#[test]
fn a_round_cannot_be_closed_before_its_time_is_up() {
    let (s, members) = Scene::started(10, 3, 2, 50 * XLM);
    s.circle.pay(&members[0]);
    let ends = BEGIN + 2 * DAY;
    s.set_time(BEGIN);
    assert_eq!(s.circle.try_close_round(), Err(Ok(Error::RoundStillOpen)));
    // One second before the end.
    s.set_time(ends - 1);
    assert_eq!(s.circle.try_close_round(), Err(Ok(Error::RoundStillOpen)));
    assert_eq!(s.circle.circle().stage, Stage::Running);
    // Exactly on the end.
    s.set_time(ends);
    s.circle.close_round();
    assert_eq!(s.circle.circle().stage, Stage::Ended);
}

#[test]
fn a_round_can_be_closed_any_time_after_its_end() {
    for after in [1, 20 * DAY] {
        let (s, members) = Scene::started(10, 3, 2, 50 * XLM);
        s.circle.pay(&members[0]);
        s.set_time(BEGIN + 2 * DAY + after);
        s.circle.close_round();
        let view = s.circle.circle();
        assert_eq!(view.stage, Stage::Ended);
        assert_eq!(view.round, 1, "the closed round stays named");
        assert_eq!(s.paid(), [true, false, false], "who paid in the closed round stays on record");
        assert_eq!(s.held(), 10 * XLM, "closing moves no money");
    }
}

#[test]
fn a_round_that_nobody_paid_can_be_closed_too() {
    let (s, _) = Scene::started(10, 2, 1, 50 * XLM);
    s.set_time(BEGIN + DAY);
    s.circle.close_round();
    assert_eq!(s.circle.circle().stage, Stage::Ended);
    assert_eq!(s.held(), 0);
}

#[test]
fn a_fully_paid_round_is_never_closed() {
    let (s, members) = Scene::started(10, 2, 1, 50 * XLM);
    s.pay_all(&members);
    // Before its end and after it.
    assert_eq!(s.circle.try_close_round(), Err(Ok(Error::EveryonePaid)));
    s.set_time(BEGIN + 5 * DAY);
    assert_eq!(s.circle.try_close_round(), Err(Ok(Error::EveryonePaid)));
    assert_eq!(s.circle.circle().stage, Stage::Running);
}

#[test]
fn a_late_payment_still_counts_until_someone_closes_the_round() {
    let (s, members) = Scene::started(10, 2, 1, 50 * XLM);
    s.circle.pay(&members[0]);
    s.set_time(BEGIN + DAY + 60);
    // Late, but nobody closed the round yet.
    s.circle.pay(&members[1]);
    assert_eq!(s.paid(), [true, true]);
    assert_eq!(s.circle.try_close_round(), Err(Ok(Error::EveryonePaid)));
    s.circle.pay_out();
    assert_eq!(s.circle.circle().round, 2);
    assert_eq!(s.balance(&members[0]), 60 * XLM);
}

#[test]
fn anyone_may_close_a_late_round_and_it_needs_no_signature() {
    let (s, members) = Scene::started(10, 2, 1, 50 * XLM);
    s.circle.pay(&members[0]);
    s.set_time(BEGIN + DAY);
    s.e.set_auths(&[]);
    s.circle.close_round();
    assert_eq!(s.circle.circle().stage, Stage::Ended);
}

#[test]
fn nothing_is_closed_before_the_start() {
    let s = Scene::new(10, 2, 1);
    s.join_all(2, 0);
    s.set_time(BEGIN + 30 * DAY);
    assert_eq!(s.circle.try_close_round(), Err(Ok(Error::NotRunning)));
    assert_eq!(s.circle.try_pay_out(), Err(Ok(Error::NotRunning)));
    assert_eq!(s.circle.circle().stage, Stage::Joining);
}

// ---------------------------------------------------------------------------
// Taking a payment back, after an early end
// ---------------------------------------------------------------------------

/// Three members with 50 test XLM and 7 units each. Round 1 is paid out to the
/// first member. In round 2 the first two pay, the third does not, and the
/// round is closed after its time.
fn ended_in_round_two() -> (Scene, StdVec<Address>) {
    let (s, members) = Scene::started(10, 3, 1, 50 * XLM + 7);
    s.pay_all(&members);
    s.circle.pay_out();
    s.circle.pay(&members[0]);
    s.circle.pay(&members[1]);
    s.set_time(BEGIN + 10 * DAY);
    s.circle.close_round();
    (s, members)
}

#[test]
fn after_an_early_end_each_payer_takes_that_payment_back() {
    let (s, members) = ended_in_round_two();
    let everything = 3 * (50 * XLM + 7);
    assert_eq!(s.held(), 20 * XLM, "the closed round's two payments wait in the circle");
    assert_eq!(s.all_money(&members), everything);

    s.circle.take_back(&members[1]);
    assert_eq!(s.balance(&members[1]), 40 * XLM + 7, "back to what it had after round 1");
    assert_eq!(s.held(), 10 * XLM);
    assert_eq!(s.paid(), [true, true, false]);
    assert_eq!(s.taken_back(), [false, true, false]);

    s.circle.take_back(&members[0]);
    // The first member paid 10 in round 1 and took its pot of 30.
    assert_eq!(s.balance(&members[0]), 70 * XLM + 7);
    assert_eq!(s.taken_back(), [true, true, false]);
    assert_eq!(s.held(), 0, "nothing is left in the circle");
    assert_eq!(s.all_money(&members), everything);
    // Round 1 stays as it was paid: the third member's payment went to the first.
    assert_eq!(s.balance(&members[2]), 40 * XLM + 7);
}

#[test]
fn a_payment_is_taken_back_only_once_and_only_by_someone_who_paid() {
    let (s, members) = ended_in_round_two();
    s.circle.take_back(&members[0]);
    assert_eq!(s.circle.try_take_back(&members[0]), Err(Ok(Error::NothingToTakeBack)));
    // The third member did not pay in the closed round.
    assert_eq!(s.circle.try_take_back(&members[2]), Err(Ok(Error::NothingToTakeBack)));
    assert_eq!(s.circle.try_take_back(&s.wallet(0)), Err(Ok(Error::NotAMember)));
    assert_eq!(s.held(), 10 * XLM, "only the second member's payment still waits");
    assert_eq!(s.balance(&members[2]), 40 * XLM + 7);
}

#[test]
fn nothing_is_taken_back_unless_the_circle_ended_early() {
    // While joining.
    let s = Scene::new(10, 2, 1);
    let members = s.join_all(2, 50 * XLM);
    assert_eq!(s.circle.try_take_back(&members[0]), Err(Ok(Error::NotEnded)));
    // While a round runs, even for a member who paid, and even after the round's time.
    s.circle.start();
    s.circle.pay(&members[0]);
    assert_eq!(s.circle.try_take_back(&members[0]), Err(Ok(Error::NotEnded)));
    s.set_time(BEGIN + 5 * DAY);
    assert_eq!(s.circle.try_take_back(&members[0]), Err(Ok(Error::NotEnded)));
    assert_eq!(s.held(), 10 * XLM);
}

#[test]
fn only_the_member_takes_their_own_payment_back() {
    let (s, members) = ended_in_round_two();
    let member = &members[0];
    let other = &members[1];
    s.e.set_auths(&[]);

    // Nobody signed.
    assert!(s.circle.try_take_back(member).is_err());
    // Another member signed a call that names this member.
    let call = s.asked("take_back", (member,).into_val(&s.e), &[]);
    assert!(s.circle.mock_auths(&[MockAuth { address: other, invoke: &call }]).try_take_back(member).is_err());
    assert_eq!(s.held(), 20 * XLM);
    assert_eq!(s.taken_back(), [false, false, false]);

    // The member signs: the circle pays from its own balance, so nothing else is signed.
    let call = s.asked("take_back", (member,).into_val(&s.e), &[]);
    s.circle.mock_auths(&[MockAuth { address: member, invoke: &call }]).take_back(member);
    assert_eq!(s.held(), 10 * XLM);
    assert_eq!(s.taken_back(), [true, false, false]);
}

#[test]
fn an_ended_circle_takes_nothing_more() {
    let (s, members) = ended_in_round_two();
    assert_eq!(s.circle.try_pay(&members[2]), Err(Ok(Error::NotRunning)), "too late once the round is closed");
    assert_eq!(s.circle.try_pay_out(), Err(Ok(Error::NotRunning)));
    assert_eq!(s.circle.try_close_round(), Err(Ok(Error::NotRunning)));
    assert_eq!(s.circle.try_join(&s.wallet(0)), Err(Ok(Error::AlreadyStarted)));
    assert_eq!(s.circle.try_start(), Err(Ok(Error::AlreadyStarted)));
    assert_eq!(s.held(), 20 * XLM);
    assert_eq!(s.balance(&members[2]), 40 * XLM + 7);
}

// ---------------------------------------------------------------------------
// Keeping the records alive
// ---------------------------------------------------------------------------

#[test]
fn a_change_tops_the_records_up_to_about_thirty_days_once_twenty_nine_or_fewer_are_left() {
    let s = Scene::new(10, 3, 7);
    let ttl = || s.e.as_contract(&s.id, || s.e.storage().instance().get_ttl());
    assert_eq!(ttl(), KEEP_ALIVE, "publishing keeps the records for about 30 days");

    // Half a day later: more than 29 days are left, so a change adds nothing.
    let half_day = DAY_OF_LEDGERS / 2;
    s.e.ledger().set_sequence_number(half_day);
    s.circle.join(&s.wallet(0));
    assert_eq!(ttl(), KEEP_ALIVE - half_day);

    // One ledger more than 29 days left: still nothing added.
    s.e.ledger().set_sequence_number(DAY_OF_LEDGERS - 1);
    s.circle.join(&s.wallet(0));
    assert_eq!(ttl(), KEEP_ALIVE_BELOW + 1);

    // Exactly 29 days left: topped up to about 30 days again.
    s.e.ledger().set_sequence_number(DAY_OF_LEDGERS);
    s.circle.join(&s.wallet(0));
    assert_eq!(ttl(), KEEP_ALIVE);
}

#[test]
fn each_of_the_six_changes_tops_the_records_up() {
    // A round can be closed long after its last payment, and a payment taken
    // back later still. So every change, not only the first, gives the records
    // their 30 days again: without that, a member could come back to records
    // that this page cannot read any more.
    let s = Scene::new(10, 2, 1);
    let (first, second) = (s.wallet(50 * XLM), s.wallet(50 * XLM));
    let ttl = || s.e.as_contract(&s.id, || s.e.storage().instance().get_ttl());
    let mut day = 0;
    // A day with no change: exactly 29 days are left, so the next change must top up.
    let mut a_quiet_day = || {
        day += 1;
        s.e.ledger().set_sequence_number(day * DAY_OF_LEDGERS);
        assert_eq!(ttl(), KEEP_ALIVE_BELOW);
    };

    a_quiet_day();
    s.circle.join(&first);
    assert_eq!(ttl(), KEEP_ALIVE, "join");
    s.circle.join(&second);

    a_quiet_day();
    s.circle.start();
    assert_eq!(ttl(), KEEP_ALIVE, "start");

    a_quiet_day();
    s.circle.pay(&first);
    assert_eq!(ttl(), KEEP_ALIVE, "pay");
    s.circle.pay(&second);

    a_quiet_day();
    s.circle.pay_out();
    assert_eq!(ttl(), KEEP_ALIVE, "pay_out");
    s.circle.pay(&first);

    a_quiet_day();
    s.set_time(BEGIN + 30 * DAY);
    s.circle.close_round();
    assert_eq!(ttl(), KEEP_ALIVE, "close_round");

    a_quiet_day();
    s.circle.take_back(&first);
    assert_eq!(ttl(), KEEP_ALIVE, "take_back");
}
