# Spec: Communications

Status: approved by the principal on 2026-12-24. §9 was amended the same day (#1575).
The lines that #1575 ships were approved on 2026-12-25 for the first iteration: every
opening, goodbye and refusal, the ship's own lines, the words of the screen and the
changelog sentence. The lines of ordinary pilots, stations and raiders in §11 were
approved on 2026-12-30 for #1577, and the lines of the people who remember the pilot for
#1578. The goodbyes of those people and the words of the Comms page followed on
2026-12-31. The principal flies #1575 and judges the number of replies after it
is merged.
Node: [#1573](https://github.com/jcfischer/seelite/issues/1573) on map #460.
Date: 2026-12-24.

This spec says how a pilot talks to people: how a conversation starts and ends,
what can be said, who remembers it, and where it is shown. Nodes #1574 to #1578
build it, and all five have. Sentences about today's game cite the file
that shows it.

The principal settled these points on 2026-12-23
([galaxy-expansion.md](../research/galaxy-expansion.md) §13):

- Every ship and station can be hailed, and different ships have different things
  to say.
- The game keeps running during a conversation.
- People remember the pilot.
- Replies appear in flight as well as on the Comms screen. On 2026-12-24, after
  seeing pictures, the principal moved them from the glass to the Courier's forward
  right screen (§9).
- The plain writing of the
  [mock-up](https://github.com/jcfischer/seelite/blob/prototype/comms-screen/spikes/comms-screen/index.html)
  sets the tone.

The T numbers below are rules. The D numbers in §12 are the choices behind them,
which the principal approved with this spec.

## What this spec does not own

| Fact | Owner |
| --- | --- |
| The clearance protocol and its answers | `docking.md` §6 |
| The struck carrier's hail, charges and who hears an offence | `civilian-combat.md` H5 to H7 |
| Reports, their source and their age | #1442 |
| Trust, and what a broken promise costs | #1450 |
| A carrier's name, standing and manifest | `carrier-identity.md` |
| Jobs, leads and the Journal | `missions-and-requests.md` |
| The first day's station control | `first-useful-day.md` D3 |
| The person who first hints at a wider galaxy | the galaxy work, not this spec |

## 1. What exists today

- The only call a pilot can make is the docking request. `c` on the keyboard and
  `B` on the pad reach `requestDockingClearance` (`src/main.ts:14348`). It asks
  the selected station, or the nearest one if none is selected. Beyond
  `VICINITY_KM` (10,000 km) it does nothing and says nothing.
- A Clean carrier that the pilot hits says "cease fire" once per incident.
  `hailTrafficCarrier` (`src/main.ts:9192`) adds a log line, sounds an alert and
  plays a spoken line. `hailRailValue` (`src/main.ts:9253`) shows its registry on
  the rail for as long as the fight lasts.
- A passing ship can relay a refinery's report about a missing freighter
  (`FreighterIncident.hear`, `src/freighter-incident.ts`). The line carries its source and age.
- The Communications page is a rail, the selected target and a log
  (`src/live-cockpit.ts:1675`). The log joins eight sources and shows the newest
  six lines (`src/main.ts:20856`). Nothing on the page can be answered.
- `src/incident-memory.ts` keeps facts, contacts, promises and receipts on the
  row of one missing-freighter incident. `src/survivor-passage.ts` is the only
  module that writes them.

## 2. Hails, calls and transmissions

**T1. Three ways to speak.** A *hail* is the pilot opening a conversation. A
*call* is someone else asking for one, and the pilot may answer or ignore it. A
*transmission* is a line that expects no answer.

**T2. Who can be hailed.** Any selected ship or station within 1,000,000 km. The
principal raised this from 10,000 km on 2026-12-24 (#1575): a radio that carries
no farther than a docking request is not believable, and a million kilometres is
3.3 light seconds one way, a delay that no player would notice missing. The game
does not simulate the delay.

- A station can be hailed over the whole range. Clearance still works only inside
  `VICINITY_KM`, 10,000 km. Farther out, `Request docking` is answered with a line
  that says so, and no clearance starts.
- A ship can be hailed only while it is a contact, because only then can the pilot
  select it. Contacts appear at 10,000 km and leave at 12,000 km
  (`TRAFFIC_MATERIALIZE_KM`, `TRAFFIC_DEMATERIALIZE_KM`), and that has not changed.
- Cruise does not close the radio.

**T3. A hail always gets an answer in words.** The table is read from the top, and
the first row that applies wins.

| The selected target | What the pilot reads |
| --- | --- |
| Nothing selected | `Select a ship or station to hail.` |
| Not crewed: a body, a rock, a canister, a wreck, a relay | `No one aboard to answer.` |
| Farther than 1,000,000 km | `Out of radio range. Close to 1 million km.` |
| The pilot is docked, or in a dock traversal, a launch or witchspace | `Radio is closed until you are in flight.` |
| Someone the pilot is shooting at, or was charged for attacking in this incident | A refusal in that speaker's words |
| Someone in a fight, or inside a station's transit lane | A refusal that gives the reason |
| Anyone else | The conversation opens |

The first four lines come from the ship, not from a person. They use the prompt
line and leave no conversation behind. Such a line leaves when it has been read,
when a call arrives, when a hail opens or when the pilot selects something else. A refusal is spoken by the other party and
is kept in that party's conversation. A hostile station still answers, because
the pilot needs to hear why it is closed to them.

**T4. A call waits 45 seconds of game time.** The right screen shows who is
calling, what they do, how far away they are and how long they will wait. The time
runs wherever the pilot is looking, in chase view as well. If the pilot ignores
the call or the time runs out, it is recorded as missed. A missed call costs
nothing: no trust, no legal heat and no lost job. The pilot can hail the caller
back while T2 allows it.

**T5. A call can arrive from someone the pilot cannot hail.** The distress call of a
freighter under attack (#1451) reaches the whole system (principal, 2026-12-26).
Stations still hear a crime only within `DISTRESS_RANGE_KM`, because a station must see
who fired. A ship that far away is not a
contact, so the pilot cannot select it. Its beacon can be selected and hailed while
the attack lasts. If the caller is not a contact, the screen says `beyond scanner range` in place of a
distance. The name is what the caller says it is. A call never creates a contact,
a scan record or a knowledge row, and it never names an attacker that the caller
has not identified.

**T6. One conversation is open at a time, and up to three calls wait.** A call that
arrives during a conversation shows as one line, `<name> is calling`, and its
time runs. It takes its place on the screen when the conversation ends. The pilot
can also answer it from the Comms screen, which ends the current conversation
politely. A fourth caller does not ring, and nothing is recorded as missed. A
raider's demand does not wait in this queue (T37).

**T7. When a conversation ends, the reason is stated.** After it ends, no further
effect is applied.

| What happened | Last line |
| --- | --- |
| The pilot ends the call | The speaker's own goodbye |
| The pilot answers another call | The speaker's own goodbye |
| A raider's demand arrives | `Call ended.` |
| The speaker ends it | The speaker's own last line |
| Distance passes 1,200,000 km, or the call's own reach if that is longer | `Signal lost.` |
| A ship the pilot is talking to stops being a contact, at 12,000 km | `Signal lost.` |
| The speaker is destroyed | `The signal stopped.` |
| The pilot docks, jumps or ejects | `Call ended.` |
| The pilot fires on the speaker | `<name> has cut the call.` |

The 200,000 km between opening and losing a call stops it from dropping and
returning at the edge. For ships the 2,000 km between gaining and losing a contact
do the same.

## 3. What can be said

**T8. A topic is an authored row.** It holds the pilot's words, the answer, the
condition for offering it, and what follows. No text is generated. A line may
carry operands such as a place, a good or an age, bound from live state. If an
operand has no value, the row is not offered.

```ts
interface TopicRow {
	id: string;
	speaker: SpeakerKind;        // freighter, patrol, miner, ... or one named person
	rank: number;                // lower is offered first; ties go by id
	say: string;                 // the pilot's words, at most 40 characters
	answer: readonly string[];   // in order, each at most 90 characters
	again?: readonly string[];   // the answer when it has been asked before
	news?: Record<string, readonly string[]>; // by kind of report; answer is said when there is none
	when?: (facts: SpeakerFacts) => boolean;
	about?: SubjectId;           // something in the hold or the Journal
	unlocks?: readonly string[];
	effect?: ConversationEffect;
	ends?: true;
}
```

**T9. At most five topics are offered, plus `End the call`.** The topics are the
first five by rank whose conditions hold. When one is used, the next takes its
place, so a sixth topic is delayed and never lost. The right screen shows three
replies at a time, and *previous* and *next* scroll through the rest (T39). Five is a starting value kept
in one constant. The principal could not judge it from the mock-up and will judge
it in flight, so no layout may depend on the number being five.

**T10. Choosing a topic does one thing once.** The choice marks the topic used,
returns its lines in order, returns its effect and unlocks its followers, all in
one step. A second press on the same row finds it gone. The game applies the
effect and may be refused, for example by a station with no free berth. The
refusal is the next line.

**T11. The effects are a closed list.**

| Effect | What carries it out |
| --- | --- |
| Request docking | `requestDockingClearance`, for the station being spoken to |
| Offer help to a disabled freighter | the `incident-aid` hold event, only within scoop range of it (#1443) |
| Hear a report | The recording step of #1442, with the speaker as its source |
| Accept or decline a sourced offer | The Journal's existing action (#1456) |
| Remember a kindness, a refusal or something told | §5, for named people and stations only |
| Refuse a raider's demand | T37: the contest starts |
| Give up cargo to a raider | T37: the tonnes leave the hold and the encounter ends |
| Bluff a raider | T37: the encounter ends, or the contest starts |
| End the call | T7 |

There is no effect that pays credits, creates a job or changes legal heat. A new
kind of effect needs an amendment here.

**T12. Found things become questions.** If the hold or the Journal contains a
subject that a topic is `about`, and the speaker has a row for it, the topic is
offered. Its text starts with `Ask about:`. Without the thing, the question is
absent. A speaker with no row for a thing is not asked about it.

**T13. Asking twice is noticed.** A used topic is not offered again in the same
conversation. If the pilot hails the same ship again, the topic returns only if it
has an `again` answer or if the facts in its answer have changed. For ordinary
ships this is kept for the session, for the last 16 ships spoken to, by carrier
instance and voyage. It is not saved.

## 4. What a speaker knows

**T14. A speaker answers from three sources and no others.**

1. Its own ship: its home, its present voyage, its destination, its manifest and
   its own condition.
2. What it has received under #1442.
3. Public record: a station's own market and berths, and, for a patrol or a lawful
   station, the pilot's legal standing, which shipyards already act on.

The world's true state is not one of them. A topic that needs something else is
not written.

**T15. News carries a source and an age.** Any statement about another place says
where it came from and how old it is, in the line itself. Passing it on does not
make it newer. A speaker with no report says that it has heard nothing.

A ship takes on the distress calls that a station heard for itself, each time it docks
there (principal, 2026-12-30). It knows what the station knew when the ship left, on
its present voyage, and passes it on under the station's name and time. A call that
went silent after the ship left is still a Mayday to that ship. An overdue load is
news from the time it was due: to every local ship in the refinery's system, and to
other ships from the refinery's own dock. It stops being news when the load or its
freighter is recovered, helped or given up. None of this is saved.

**T16. A pilot may decline.** A speaker never states a false route or cargo. The
one exception is an authored deception. The false distress call of #1452 gives no
clue that it is false (principal, 2026-12-27). A ship carrying contraband declines to name its cargo. One in four of
the other ships also declines, so that silence proves nothing. The draw is made for
the carrier instance, its voyage and its leg. A draw for the ship alone would make a
ship that always answered give itself away by declining once. Asking again on the same
leg gives the same choice, also after a reload. Standing plays no part in the choice,
so neither an answer nor a silence says whether a ship is Wanted.

**T17. An answer about cargo names the main good and nothing else.** It gives no
tonnage and no standing, and it does not fill in the scan record. A full manifest
and a standing still need the Identity Scanner (`carrier-identity.md` F4). One thing
does follow from T16: a ship that answers carries no contraband. D6 puts that to
the principal.

**T18. Speakers are introduced.** The first line on the right screen and the header on the
Comms screen give a name and what the person does. One name is used throughout:

| Speaker | Name shown |
| --- | --- |
| Ordinary ship | Its drawn name and its trade: `RAANAR, freighter` |
| Station | `QUERIOR, approach control` |
| Raider | `Raider 01`, as the scanner shows it |
| Rescued survivor | `Survivor of the RAANAR` (see D9) |
| Evidence buyer | The station and the role: `QUERIOR, merchant` |

Ordinary pilots have no personal names, because the game has none for them.

## 5. One memory of a person

**T19. `src/incident-memory.ts` stays the only record of a person.** Comms reads
it and writes to it. It does not keep a list of its own.

**T20. One person has one identity and one row.**

| Person | Identity | Where the row is |
| --- | --- | --- |
| Met through an incident | Incident id and contact name | The incident's `contacts`, as today |
| A station | Its `CarrierKey` | A list for each galaxy, owned by the same module |
| A named story character, later | An authored id | The same list |

The incident id is needed because every survivor is saved under the same name,
`Freighter survivor` (`src/world-state.ts:1435`). An evidence buyer is a station
in a role, so its identity is the station's key and the role. #1446 shipped the role
alone in `buyer`, and #1450 writes the same in `beneficiary`: the station is the
destination in the incident's own binding, so saves already written keep their
meaning.

A survivor whose incident is still kept is never also in the list. The parser refuses a
save in which they are. A merchant can be in both, because they may buy from several
incidents. They are shown once, and judge the pilot by all their deals. If #1438 drops a settled incident, its contact row *moves*
to the list with the incident id as its identity.

**T21. What is added to a row.** Both fields are optional on an incident's contact:

```ts
interface Meeting {
	lastAtS: number;
	remarks: {
		topic: string;
		kind: "kindness" | "refusal" | "told";
		atS: number;
		good?: string;
	}[];
	ashore?: { galaxy: number; system: number; stationId: string };
}
```

`lastAtS` is the time of the last conversation. Three topics exist: `cargo-returned`,
`report-carried` and `tip-declined`. `good` names the commodity of `cargo-returned`,
so the station can say what it got back. No other topic may have one.

`ashore` is the station where a broken passage ended. Only a contact with a broken
passage may hold it, and it must name a station that exists. A save from before #1578
has none. Its survivor is listed under "You have met", without `Hail`.

A survivor who declined the passage, was never asked, or landed at their own station
is remembered like any other. They become a contact at the first conversation, resting
on the rescue itself. An incident has one survivor and so one such contact.

A row in the galaxy's list also says how the rescue ended (`rescued`) or how the last
deal stands (`dealt`), because the incident that knew it is gone.

A remark names the authored topic, and never stores its text. A promise is not a
remark. It stays an `IncidentPromise`, and Comms reads its status there. This spec
adds no new kind of promise.

**T22. Ordinary, unnamed pilots are never saved.** Their conversations last for the
session. A station gets a row only once there is a remark to keep.

**T23. Limits.** A galaxy's list holds 64 people, and a person holds 8 remarks. The
incident limits stay as they are. When the list is full, the station that was met
longest ago goes first. After the stations, the person met longest ago goes, if
all their promises are settled and any introduction has been used. A person with an
outstanding promise or an unused introduction is never dropped. If nobody can be
dropped, the new person is not saved, and the conversation still works. That cannot
happen today: an incident is kept while a promise is outstanding or an introduction can
still bring a tip, so nobody in the list is owed anything. A ninth
remark replaces the oldest `told`, then the oldest `refusal`, then the oldest
`kindness`.

Every rescued survivor counts against the 64 once their incident is let go.

**T24. Saves.** An absent field reads as today's behaviour, and an empty list is not
written, so the hash of an existing save does not change. This is how
`missingShipments` was added. A malformed row is refused with a message that names
the fault. Two parts of today's code need care:

- `rememberIncident` compares contacts whole (`src/incident-memory.ts:207`), so
  adding a remark would be refused as an erased contact. The comparison must use
  the identity fields and allow remarks to grow.
- `fail` in that module gives one message for every fault. The new faults need
  their own.

People survive the pilot's death, as the incident's knowledge does today.

**T25. Trust belongs to #1450.** It shipped as `tipsWithheldUntilS` in
`src/breach-report.ts`. Comms asks one question: does this person trust the
pilot now? If the answer is no, the person opens coldly and their private tips are
not offered. Their ordinary topics stay. A refusal or a missed call in
conversation never lowers trust.

**T26. Memory shows in the opening.** A person's first line is chosen in this order:
a broken promise they know about, an outstanding promise, a kindness, a refusal,
an earlier meeting, a first meeting. The last thing that passed between them can
also unlock topics.

A broken or a running promise is mentioned every time. Thanks are given in the first
conversation after the deed. A deed counts as thanked for when `lastAtS` is later than
the deed. In the galaxy's list a survivor holds `thanked` instead, because the time of
the deed went with the incident. Both are saved, so thanks are not repeated after a
reload. A refused tip is mentioned once, after the thanks if both
are due, and not at all if a death has opened the tip again. A station that has two
things to thank the pilot for names the later one.

A merchant who has not heard of a breach speaks as if the promise were kept: they hold
the pilot to it while it runs, and thank them for it afterwards.

`Heard of any work?` is offered only while there is a tip to pass on, or while a
survivor's introduction can still bring one. A merchant without a tip is not asked.

People ashore are hailed from the Comms page, within radio range of the station they
are at. They never call the pilot. Out of range they are listed under "You have met",
without `Hail`. A passenger can be hailed too, and has no distance. A person whose
whereabouts nobody wrote down is listed without `Hail`.

A survivor whose ship the pilot attacked refuses every hail, in the freighter's words,
and never thanks or greets the pilot. They pass on no tip either. An attack is sustained
fire, as the assault charge counts it, or a missile of the pilot's, whoever destroys the
ship later. A stray hit is forgiven (principal, 2026-12-31). The incident keeps an attack as
`assaultedByPilot` and a kill as `attack.byPilot`, and the galaxy's list keeps either as
`attacked`. A collision is not a shot. A save from before #1578 has only the kill, so a
freighter that somebody else destroyed in it reads as not attacked. The captain's payment for a
tonne is still withheld for a kill alone.

## 6. Who is heard first

**T27. The order is warnings, stations, calls, chatter.**

1. Warnings: the low-hull alarm, the eject warning and an incoming missile. They
   keep the places and sounds they have now.
2. Stations: approach control's answers, a refused clearance included, and
   first-day guidance.
3. Calls, and the open conversation.
4. Chatter: relayed reports and other transmissions that ask nothing.

**T28. A conversation never hides a warning.** When a warning sounds, the
conversation shrinks to one line, `<name>, on hold`, in a bar across the foot of
the right screen. The target readout returns above it, because a warning is when
the pilot needs it. A waiting call shows `<name> is calling` in the same bar. The talk control does nothing,
so a pilot cannot choose a reply by accident. The next line and any time limit
wait as well. The conversation returns, with the same line and the same replies,
four seconds after the warning last sounded. For a missile it returns when the
missile is gone. The hold follows the sound and not the text, because the low-hull
line stays up for a damaged ship's whole flight home (`src/hull-alarm.ts`). The
hail range and the rest of the world keep running.

**T29. A station's answer interrupts a call for one line** and is not mixed into the
other person's conversation. If the pilot is talking to that station, the answer is
the next line of the conversation. Chatter waits until nobody else is speaking. After 30
seconds it goes to the event log unseen.

## 7. Controls

**T30. One control talks, and two walk the list.** The number keys keep their
present jobs. A reply has no number, on the right screen or on the Comms screen.

| | Keyboard | Pad, in flight | Mouse, steering | Mouse, free pointer |
| --- | --- | --- | --- | --- |
| Talk | `O` | `A` | Middle button | Click the call or the reply |
| Next | `P` | d-pad down | Wheel down | |
| Previous | `I` | d-pad up | Wheel up | |

*Talk* hails the selected target when nothing is open. When a call or a
conversation is on the right screen, it chooses the marked row. While someone is still
speaking, it shows their next line at once.

A waiting call is a list with two rows, `Answer` and `Ignore`. `Answer` is marked
first. A conversation's list is its topics and then `End the call`. The mark
starts on the first topic. The list wraps, so one press of *previous* reaches
`End the call`.

The controls act on a call or a conversation only while the pilot can see it. In
chase view, and while they look at a side console or the radar, *talk*, *next* and
*previous* do nothing to it. With nothing open, *talk* still hails.

**T31. Why the number keys are not used.** `1` to `8` turn the head, change the seat
and view, anchor the drill and save a postcard. `9` opens the Commander
screen, and `0` is free since #1584. A reply on `1` would take the port console away
from a pilot who is talking, or would answer when the pilot meant to look left.

**T32. What the three keys share.** `I`, `O` and `P` lie side by side on the right
of the keyboard, away from the flight and target keys, and in the same place on US
and Swiss layouts. No flight command uses them. The `?perf` panel uses them for
restore, craters and class, and it keeps them while it is open. `b` already works
this way (#892).
`tests/perf-panel-keys.test.ts` allows only `b`, so #1575 has to extend that list
(D1).

**T33. The pad.** `A` launches when docked and skips a dock traversal. It does
nothing in open flight, so that is where it talks. The registry needs a scope for
this, or it will report a collision. The d-pad walks the list only while a list is
on the right screen. Otherwise up faces forward or centres the chase camera, and down
belongs to the frame instrument. Left and right always turn the head. When a
console holds the pad, the d-pad and `A` work on that console's rows, as they do
now.

**T34. The mouse.** Steering captures the pointer, so a pilot cannot click a row
without releasing it. The wheel and the middle button do nothing in the cockpit
today, and they give the mouse a complete path. Photo mode keeps the wheel. With a
free pointer, a click on a row chooses it, and that click neither captures the
pointer nor fires.

All three controls are ordinary rows in `src/commands.ts`, so the Controls page
lists them and the keys can be moved. The right screen prints the bound names, and only
those of the device used last: the keys, or the pad. Both always work.

## 8. Which calls use this path

**T35.** Each existing or planned voice moves as follows.

| Voice | Under this spec |
| --- | --- |
| Struck carrier's hail (#396, #429) | Stays a transmission, with the same words and alert. The hail, its line in Events, the rail value, the charge line and a relayed report give the ship's drawn name (T18), not its registry (principal, 2026-12-25). It opens no conversation |
| Docking request | `Request docking` is the first topic at every station. It gives the same grant, queue place or refusal as `c`, which stays |
| Relayed report (#1434, #1442) | A transmission. The ship can then be hailed and asked about it |
| Distress call (#1451) | A call from `Unknown freighter`, once in an attack: when it starts, or when the pilot enters the system during it. Answering promises nothing, and ignoring it changes nothing about the incident. When the raider is gone the crew says so in one more line, unless the pilot also shot at the freighter |
| False distress call (#1452) | The same call with the same controls, once. Nothing in its words, layout, sound or waiting time marks it as false, and nothing the pilot can check does (principal, 2026-12-27). A crew hailed again says `We're still here. Please hurry.`, whether it is real or not |
| Approach from a known person (#1456) | A call when the pilot is within hailing range of the place where the person is |
| Station control on the first day | Stays on the docked console. Its record goes to the event log |

`requestDockingClearance` uses the selected station or the nearest one. The
conversation must pass the station it is speaking to, because the pilot may change
target while talking.

**T36. If a planned node lands before Comms,** it uses what exists today and keeps
its own rows, so nothing has to be written twice.

| Node | Before #1575 | What #1575 or #1576 then changes |
| --- | --- | --- |
| #1442 | Its reports go to the log, the Journal and the station report | Nothing in the reports. #1577 reads them |
| #1450 | Price, promise and breach are on the station report | Nothing. #1578 reads trust from it |
| #1451 | Landed after #1575 | A call in the Courier. A cabin without the screen shows the first line in the prompt line. Both write the line to Events |
| #1452 | Landed after #1575 | The same call as #1451, in both kinds of ship, with the same one line in Events. It is not repeated |
| #1456 | The offer is in the Journal and the station report | A call offers the same row and runs the same accept action. The offer is held once, and only acceptance uses up the introduction |

These nodes should keep each line as a row with a speaker, a text, a time and a
source. That is all Comms needs.

**T37. A raider's demand.** Half of the raiders that reach the contest ask for cargo
first. The raider says so in a call that needs no answer key: the demand and its
replies appear at once. It waits 12 seconds before it tries for a lock, and silence
counts as refusal. The demand ends an open conversation and goes ahead of waiting
calls. If a warning is sounding when it would start (T28), the raider makes no
demand and the contest starts as it does today. The 12 seconds start when the
demand is on the right screen. A warning during them holds the count, as T28 says.
Nothing else does: a pilot who looks away, opens a side console or changes the view
does not stop them. There is no demand in a ship without the right screen, or while
the pilot cannot see it. The replies, in the words of §11, are:

- `Refuse.` The contest starts as it does today.
- `Drop the <good>.` Offered only if the pilot owns at least 5 t of one good. It
  names the largest such lot and never a job's entrusted cargo. The tonnes leave the
  hold in one Holdings act, and the encounter ends.
- `Say the patrol is on its way.` It works if a patrol is on the scanner or a
  lawful station could hear the pilot (`stationsInEarshot`). The raider then leaves
  and the encounter ends. Otherwise the raider says that it sees nobody, and the
  contest starts.

Ending the call, or answering another one, is a refusal. So is leaving cruise: the
fight then starts at once, as it does when a pilot leaves cruise during the contest.

Both endings use the encounter's `lost` ending, which today means that a raider
gave up without a lock.

The raider does not know what is in the hold, and it does not say that it does. No
reply is an offence, and none adds legal heat. The game has no way to drop cargo
today and no ship but the pilot's can scoop, so the tonnes are gone and do not
float behind.

## 9. On the right screen

**T38. The Courier's forward right screen holds everything.** A waiting call or an
open conversation takes the place of the target readout. It shows the speaker's
name and what they do, the distance, the last line and the replies. When it ends,
the target readout is back as it was. No console has to be focused.

The principal chose this on 2026-12-24 after seeing a block on the glass, which was
removed.

**T39. Its rules.**

- It uses the deck's type and colours, and nothing smaller than the deck's own
  smallest type, 17 px on a face of 449 by 272.
- Three replies are shown at once. Arrows and a count such as `2/6` say that there
  are more, and the marked reply is always among them.
- A line of 90 characters and three replies fit. A machine without Arial Narrow gets
  its own face, narrowed to the same width.
- Once the station has granted clearance, its berth is named under the line,
  because the target readout that names it is covered.
- ETA, relative speed, legal standing, cargo and fuel are covered during a call. The
  clearance and its time, the docking ring, the corridor and the target's distance
  stay on the glass and the alert strip.
- A pilot who cannot see the screen gets one short line and no replies: `<name> is
  calling`, `<name> is on the radio` or `<name>, on hold`. A refused hail is read
  there in full, with the name first, as in `ARAN: Not now. I'm in the station's
  lane.` It stays for its reading time. Other last words are shown the same way, and
  a line of the pilot's own ship, such as `Signal lost.`, has no name. The principal
  decided on the refusal on 2026-12-24. In chase view the line is under the
  prompt. While the pilot looks at a side console or the radar, it is in the alert
  strip. Calls, lines and their times go on meanwhile.
- It is hidden when docked, in Photo mode and during the opening.
- A line stays for at least three seconds, or 60 ms for each character if that is
  longer. The last line stays until the conversation moves on.
- Replies appear when the speaker has finished.
- A call sounds the existing message tone once. It does not repeat. A distress call
  sounds its own signal instead (#1451).
- Only the last line is shown. A line from the ship itself is labelled `SHIP`.

**Every ship with the deck has the radio** (principal, 2026-12-26, node #1716).
`hullHasDeck` (`src/cockpit-eye.ts`) says which ships those are. Where this
section says the Courier, it means all of them. The Longwall has no screen that can
hold a conversation, so its radio is off: *talk* does nothing, nobody calls, and
`c` asks for clearance as it always did. The same holds in any ship until its deck
has loaded.

**T40. Voice.** Text comes first and is complete without sound. Approach control's
answers, the welcome and "cease fire" are spoken as today, also when clearance is
requested in conversation. New lines are silent. A spoken warning is never delayed
by a conversation.

## 10. On the Comms screen

**T41. People on one side, the conversation on the other.** The list has four
groups in this order: `Calling you`, `In range`, `Missed`, `You have met`. In range
puts stations first and then the nearest ship. A person appears once, in the first
group that fits. If their call was missed and they are still in range, their row
says so. Choosing a person shows their conversation. If they are in range
and nothing is open, the first reply is `Hail`.

**T42. The conversation scrolls inside the console, and the replies stay in view
below it.** The game keeps the last eight conversations of the session, with up to
60 lines each. They are not saved. After a reload, a person who remembers the pilot
shows one line for each remark, with its age.

**T43. The rail stays.** Clearance, hails and standing remain at the top of the page
in both views.

**T44. Events get their own view on the same page.** The page has two buttons,
`People` and `Events`. The view cannot be called Log, because the Courier's key for
the Journal reads `LOG` (`src/courier-deck/layout.ts:26`). It cannot be a page of
its own there, because all seven keys of that bank are in use.

These lines move to Events, each with its time:

- raiders destroyed, under repair and back in service
- the pirate relay and its tender
- relayed freighter reports
- the struck carrier's hail
- charges
- rating hints
- first-day station control
- what the last death cost

Events shows every line its sources still hold and scrolls. Today's cut to six
goes, and the limits on each source stay. A finished conversation adds no event. A
missed call does.

**T45. The page works everywhere.** It is the same page on the Courier deck and on
the older panels, and all of it can be used by mouse, keyboard and pad.

**T46. Probes that read the page.** #1576 moves each one to where its line now
lives and removes no assertion.

| File | What it reads |
| --- | --- |
| `scripts/probe-death.mjs`, `scripts/probe-eject.mjs` | What a death cost |
| `scripts/probe-first-day.mjs` | Station control's lines |
| `scripts/probe-missing-freighter.mjs`, `scripts/probe-requests.mjs` | The relayed report |
| `scripts/probe-raider-consequence.mjs`, `scripts/probe-relay.mjs` | Kill and repair lines |
| `scripts/probe-rung-up.mjs` | The rating hint |
| `scripts/probe-witnesses.mjs` | The rail's hail value, the hail and the charge |
| `scripts/probe-traffic-engagement.mjs` | The standing readout on this page |
| `scripts/probe-pad-panels.mjs` | Expects nothing on this page to take focus, which stops being true |
| `scripts/lib/destination-hooks.mjs` | The charge line |
| `scripts/capture-views.mjs`, `scripts/lib/view-set.mjs` | The `raider-log` view of the canonical set |

## 11. Lines

The principal approved the openings, the goodbyes, the patrol's line under attack and
the two docking answers on 2026-12-25, for the first iteration (#1575), and every
other line of the freighter, patrol, miner, prospector, station and raider on
2026-12-30 (#1577). The survivor's two lines are samples, and neither may ship before
the principal has read and edited it (S6). A change to an approved line needs a new
yes. Words in braces are operands. A length of time is said in words, such as
`12 minutes`. They follow the script rules
S1 to S5: say who is speaking, say what is happening first, and let people sound
different.

**Freighter.** Cares about the schedule.

| Moment | Line |
| --- | --- |
| Opening | `{ship}, freighter. I'm on a schedule, so be quick.` |
| Where are you headed? | `{destination}. I'm due there in {time}.` |
| What are you carrying? | `Mostly {good}.` |
| The same, declined | `That's between me and the buyer.` |
| Any news? Overdue | `{source} says a load of {good} from {origin} never arrived. That was {age} ago.` |
| Any news? Mayday | `{source} heard a freighter call for help near {system}. That was {age} ago.` |
| Any news? Silent | `{source} heard a Mayday near {system}, and then it stopped. That was {age} ago.` |
| Any news? None | `I've heard nothing. I only talk to the dock.` |
| Route, again | `Still {destination}. Nothing has changed.` |
| Cargo, again | `Still {good}. It's the same load.` |
| Cargo declined, again | `I told you, that's between me and the buyer.` |
| News, again | `You've had all my news.` |
| Goodbye | `Right. {ship} out.` |

**Patrol.** Cares about the law. It sends no help, because nothing in the game
answers a call yet (#428).

| Moment | Line |
| --- | --- |
| Opening | `{ship}, patrol. Go ahead.` |
| Is my record clean? Clean | `Your record is clean. Keep it that way.` |
| The same, Wanted | `No. You're wanted here, and the shipyards won't take you until that passes.` |
| Any trouble about? Overdue | `{source} reported a load of {good} overdue, {age} ago. I have nothing newer.` |
| Any trouble about? Mayday | `{source} heard a freighter call for help near {system}, {age} ago. I have nothing newer.` |
| Any trouble about? Silent | `{source} heard a Mayday near {system} go silent, {age} ago. Nobody had answered it.` |
| Any trouble about? None | `Nothing reported. I'd like it to stay that way.` |
| Where are you headed? | `I'm on patrol. I don't give out my route.` |
| Record, again, Clean | `Still clean.` |
| Record, again, Wanted | `You're still wanted here.` |
| Trouble, again | `Nothing new since you last asked.` |
| Route, again | `I told you, I don't give out my route.` |
| Under attack | `Not now. I'm in a fight.` |
| Goodbye | `Patrol out.` |

**Miner.** Tired, and glad of company.

| Moment | Line |
| --- | --- |
| Opening | `Hello there. {ship}, mining ship. It's nice to hear a voice.` |
| Where are you headed? | `{destination}. I'll sleep when I've docked.` |
| What are you carrying? | `Mostly {good}. Nothing worth stealing, if that's why you ask.` |
| The same, declined | `I'd sooner not say. Nothing personal.` |
| Any news? Overdue | `A load of {good} is late. I have that from {source}, and it's {age} old.` |
| Any news? Mayday | `Somebody called Mayday near {system}. I have that from {source}, and it's {age} old.` |
| Any news? Silent | `There was a Mayday near {system}, then nothing. That's from {source}, {age} ago.` |
| Any news? None | `No news here. I've had nobody to talk to.` |
| Route, again | `Still {destination}, and I still haven't slept.` |
| Cargo, again | `Still {good}, same as before.` |
| Cargo declined, again | `I'd still sooner not say.` |
| News, again | `That's all I know.` |
| Goodbye | `Good talking to you. Fly safe.` |

**Prospector.** Cares about places and says little about its own plans.

| Moment | Line |
| --- | --- |
| Opening | `{ship}, prospector. What do you need?` |
| Where are you headed? | `{destination}. I don't talk about where I go after that.` |
| Know any good rock? | `There's a charted field near {body}. Everyone knows that one.` |
| What are you carrying? (always declined) | `If I told you, you'd go and look for it.` |
| Any news? Overdue | `{source} was still waiting for a load of {good}, {age} ago.` |
| Any news? Mayday | `{source} heard a Mayday near {system}, {age} ago. I'd be careful there.` |
| Any news? Silent | `{source} heard a Mayday near {system}, {age} ago. It went quiet, and nobody had answered.` |
| Any news? None | `Nobody tells me anything, and I don't ask.` |
| Route, again | `{destination}, as I said.` |
| Good rock, again | `Only the one near {body}.` |
| Cargo, again | `No. Go and find your own.` |
| News, again | `I've nothing new for you.` |
| Goodbye | `All right. {ship} out.` |

**Raider.** Wants cargo and not a fight.

| Moment | Line |
| --- | --- |
| Demand | `Drop your cargo, pilot, and I'll let you go. Don't take long.` |
| The pilot refuses (pilot) | `I'm keeping my cargo.` |
| Raider's answer | `Your choice.` |
| The pilot gives in (pilot) | `Take the {tonnes} t of {good}.` |
| Raider's answer | `Good. Now keep flying.` |
| The pilot bluffs (pilot) | `There's a patrol on its way.` |
| The bluff works | `I see them. Another time.` |
| The bluff fails | `I've looked. There's nobody there.` |
| The pilot says nothing for 12 seconds | `No answer? Have it your way.` |

**Station.** Approach control is brief and exact.

| Moment | Line |
| --- | --- |
| Opening | `{station} approach control. Go ahead.` |
| Request docking (granted) | `Clearance granted. Proceed to your berth.` |
| Request docking (hostile) | `Docking request denied. You are hostile.` |
| What are you short of? | `{good}. We'll buy what you bring.` |
| Any news? Overdue | `{source} reported a load of {good} overdue, {age} ago. Nothing since.` |
| Any news? None | `Nothing overdue that we know of.` |
| Shortage, again | `Still {good}.` |
| News, again | `Nothing new to report.` |
| Goodbye | `{station} out.` |

The two docking answers are the lines that `src/comms.ts` already speaks.

**Rescued survivor, met again.** For #1578.

| Moment | Line |
| --- | --- |
| Brought home | `It's you. You brought me home from the {ship}. I haven't forgotten.` |
| Passage declined, or never asked | `You got me out of the {ship}. I'm safe here, and that's your doing.` |
| Promised, not home yet | `I'm still counting on you to get me to {home}.` |
| Promise broken | `You got me out of the {ship}, but you never took me home as you promised.` |
| The pilot declined their tip | `You turned down my tip. No hard feelings.` |
| Later meetings | `Hello again. It's good to hear from you.` |
| The pilot asks | `How are you?` |
| At home | `Better. I'm glad to be home.` |
| Safe ashore | `I'm all right here. It's quiet.` |
| The pilot asks | `Heard of any work?` |
| Has a tip (#1456) | `{source} was short of {good}, {age} ago. I thought of you.` |
| Has none yet | `Nothing yet. I'll tell you when I do.` |

**Buyer of a flight recording.** For #1578. A merchant, unless a row says otherwise.

| Moment | Line |
| --- | --- |
| The exclusive sale still binds | `The recording is mine alone for another {time}. I'm holding you to that.` |
| Has learned of the breach | `That recording was meant for me alone, and now the {buyer} has it too.` |
| Said straight after it | `You'll get no tips from me for a while.` |
| The penalty is over | `I haven't forgotten about that recording, but we can do business again.` |
| Promise kept, or the breach is not known | `As far as I know, you kept that recording between us. Thank you.` |
| Ordinary sale | `You sold me a flight recording. What can I do for you?` |
| Shared for nothing | `You gave me that recording for nothing. Thank you.` |
| The pilot asks | `Heard of any work?` |
| Has a tip (#1456) | `{source} had courier work, {age} ago. You might ask there.` |
| The authority, sold or shared | `Your flight recording is on file. Thank you for bringing it in.` |

**Station that owes the pilot thanks.** For #1578, in place of the ordinary opening.

| Moment | Line |
| --- | --- |
| The pilot returned its cargo | `{station} approach control. Thanks for returning our {good}. Go ahead.` |
| The pilot carried in a report | `{station} approach control. Thanks for the report you carried in. Go ahead.` |

**Goodbyes, and the Comms page.** For #1578. Approved by the principal on 2026-12-31. A
change to any of these words needs a new yes.

| Moment | Line |
| --- | --- |
| A survivor ends the call | `Take care out there.` |
| A buyer ends the call | `{station} {role} out.` |
| The page, for returned cargo | `You returned their {good}.` |
| The page, for a carried report | `You carried in a distress report.` |
| The page, for a refused tip | `You turned down their tip.` |

On the same day the principal approved that a survivor whose ship the pilot attacked
refuses with `You shot at me. I'm not talking to you.`

## 12. Decisions for the principal

The principal decided D1 and D11, agreed D6, D7 and D8 one by one, and approved the
rest as recommended, all on 2026-12-24.

- **D1. Keys. Decided 2026-12-24:** the right side of the keyboard. That gives
  previous on `I`, talk on `O` and next on `P`, shared with the `?perf` panel. The
  cursor keys already strafe, and `L` tuned the docking approach until #1584.
- **D2. Pad.** `A` talks in flight, and d-pad up and down walk the replies while a
  list is showing. Recommended, because `A` does nothing in open flight today.
- **D3. Mouse.** The middle button talks, and the wheel walks. Recommended, because
  the left button fires.
- **D4. Reach and patience.** Hails work to 1,000,000 km, and a caller waits 45
  seconds. The first was 10,000 km, to match docking requests, until the principal
  raised it on 2026-12-24 because the longer reach is believable and its delay of 3.3
  seconds would not be missed. The second is the mock-up's figure.
- **D5. Names.** Ordinary pilots go by their ship's name and trade. Recommended,
  because a personal name would have to be invented for every ship and would then be
  forgotten.
- **D6. Cargo by asking. Agreed 2026-12-24.** A pilot without a scanner may learn a ship's main good by
  asking, and one honest ship in four declines. A ship that answers is therefore not
  smuggling. It gives a reason to talk. The scanner is still
  needed to see standing, tonnage and what a silent ship carries.
- **D7. Raider demands. Agreed 2026-12-24.** Half of the raiders ask first and hold
  their attack for 12 seconds, because without the wait there is no time to read the
  demand.
- **D8. Giving up cargo. Agreed 2026-12-24.** The tonnes go straight to the raider
  and cannot be scooped back, because a canister that no raider can collect would make every
  surrender free.
- **D9. The survivor's name.** Show `Survivor of the <ship>` for now. Recommended,
  because every survivor is saved with the same words. Real names would need a list
  that the principal approves, and would apply to new incidents only.
- **D10. Events.** A second view on the Comms page, called Events. Recommended,
  because the Courier has no free key and already uses `LOG`.
- **D11. Memory. Decided 2026-12-24:** 64 people for each galaxy. Each person keeps 8
  remarks, which is the recommended default. The limit of 16 on each list inside one
  incident does not change. #1578 reports the size of a save with a full list.
- **D12. Place. Decided 2026-12-24:** the Courier's forward right screen, in place of
  the target readout, with three replies at a time. The principal judged it readable
  in the normal and the wide lens. Other ships were deferred, and #1716 gave the
  screen to every ship that flies the deck.

One question stays open by the principal's choice (Q21): whether five replies are
too many. It is judged in flight after #1575 is merged. The Courier's screen shows
three of them at a time.

## 13. Values to tune

They live together in the conversation module. The names are proposals.

```ts
HAIL_RANGE_KM = 1_000_000;
CALL_LOST_KM = 1_200_000;
CALL_WAIT_S = 45;
CALLS_WAITING = 3;
REPLIES_SHOWN = 5;
LINE_MIN_S = 3;
LINE_S_PER_CHAR = 0.06;
CHATTER_WAIT_S = 30;
WARNING_HOLD_S = 4;
CARGO_DECLINE_SHARE = 0.25;
RAIDER_DEMAND_SHARE = 0.5;
RAIDER_DEMAND_WAIT_S = 12;
RAIDER_DEMAND_MIN_T = 5;
PEOPLE_KEPT = 64;
REMARKS_KEPT = 8;
```

All times are game time, except how long a line stays, which is reading time on the
wall clock.

## 14. What each build node takes from here

| Node | Sections | How it is shown to work |
| --- | --- | --- |
| #1574 | §2 to §4, T27 and T28 as rules | Headless, in tests/conversation.test.ts: which topics are offered and in what order, one effect for one choice, unlocking, questions about found things, every row of T7, a missed call, the hold during a warning |
| #1575 | §2, §6, §7, §9, and T35's first two rows | A new browser probe, in the Courier, that hails, answers, ignores and flies a whole docking during a conversation. It checks that the target readout comes back unchanged, that the controls leave a call alone in chase view, that a call shows and runs while a side console is open, and that a cabin without the screen has no radio. It also checks that `c` still works and that the struck carrier's words and alert are the same, under its drawn name. The principal flies it after the merge. Other ships are deferred |
| #1576 | §10 | The probes of T46, the canonical view set and the principal's yes |
| #1577 | §4, T13, T37, §11 | Headless, in tests/pilot-talk.test.ts, with rows bound to a real voyage, and in tests/raider-demand.test.ts. The principal approves every line |
| #1578 | §5 | Headless, in tests/contact-memory.test.ts, the save probe, and the save and restore model check |

#1574 imports neither Three.js nor `src/main.ts`. The game passes in the facts and
carries out the effects. #1575 needs an opening, a refusal and a goodbye for each
kind of ship and for stations. It takes them from the approved lines of §11 and
adds no other topic except `Request docking`. #1577 also has to add the step that
gives up cargo.

When #1578 is built, it amends `persistent-world-state.md` with the new list.
