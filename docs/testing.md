# Testing on a real console

What the automated tests cannot tell: whether the console agrees with us.
This file says how to run a session, what to look at, and what has been seen
to work so far.

## Running a session

```sh
python3 -m pipeline.build_page                  # after any change to web/
RECORD=1 ./run.sh frantics
```

- The bridge writes everything to `work/sessions/<game>-<time>.jsonl`: each
  message in full, both ways, and the phones' own logs (views, taps, errors)
  on one clock.
- The phone shows a small red **bug** button on the left edge. Tap it when
  something is off: it puts a numbered mark into the recording. Say or write
  down what was wrong with that number ("2: the ball rolls the wrong way").
- Open the link the bridge prints for that run: an older link has no button.
  With your own tunnel the link never changes; reload the page instead.
- After a new build reload an open page twice: the first time it may still
  show the old one from its cache.
- Afterwards:

  ```sh
  node scripts/session.mjs              # the newest recording, readable
  node scripts/session.mjs --marks=20   # only 20 seconds around each mark
  node scripts/session.mjs --all        # with the tilt stream
  ```

A recording holds names and selfies. It stays in `work/`, which git ignores;
do not commit it or build test data from it. Tests get made-up data.

When it is unclear what is right, play the same moment with the original app
through the capture relay and compare.

## Order

1. Demo on the phone, no console: `./run.sh demo frantics`. Sizes, layout,
   motion, the fox's voice.
2. Frantics, one phone: sessions 1 and 2 below.
3. Two phones, briefly: joining, reloading the page, locking the screen,
   coming back.
4. Knowledge is Power, a whole game.
5. That's You!, a short game, to see that nothing broke.
6. A real evening with three or four phones.

## Session 1: Frantics, what many levels share

Write the answer beside each question.

| # | Do | Look at | Answer |
|---|---|---|---|
| 1 | Join, name, selfie | Is one animal marked as yours? Does picking another change it on the TV? | 2026-12-22: the console gives one after the selfie and takes other picks (recording); the TV shows a closed box until the shake, as with the app, so there is nothing to see there. The app only shows the animal it found and hides the grid behind an edit button; the page now does the same. Seen without its picture: new code with old styles, as the page's cache changed builds while loading; fixed, to be seen again |
| 2 | Shake out of the box | Does it work at the first try? | 2026-12-22: three shakes are enough and count at once when the name was already filled in. After typing a name iOS offered "Undo Typing" on a shake: typing now stays out of its history (works, seen the same evening). The app's next step was missing, "shake to shape" with THAT'S ME: added, seen: the avatar changes on the TV. The button under it was off the screen (393x651): fixed, to be seen again |
| 3 | Calibrate, holding the phone as you like | Does it accept a normal pose, and refuse a steep one? | 2026-12-22: nobody knew what to do. In the app the dot follows the tilt and has to be held in the middle, there is no button: the page now does the same, to be seen |
| 4 | Any level with tilt | Left is left and forward is forward? As strong as you expect? | 2026-12-22: the page sent plain gravity, so neutral was a phone lying flat. It now counts from 40 degrees as the app does (checked against the app's own traffic), to be seen |
| 5 | Any level with a swipe | Does the character go where you swiped? | |
| 6 | Any level with the launcher (Chair, Kings) | Does the TV show the aim while you pull, or only the shot? | 2026-12-22: the chair flew the wrong way. The app sends the way to the finger and the console turns it round; the page had turned it already. The arrow pointed the wrong way too. Fixed, to be seen again |
| 7 | Any level with a held button | Does it stay held, also when the counters change? | |
| 8 | Look at the colour of the controls | Is it your player's colour on the TV? | |
| 9 | Walk, if it offers a list of games | Does a pick start that game? If so, single levels can be tested at will | |

## Session 2: Frantics, screens of single levels

| # | Level | Look at | Answer |
|---|---|---|---|
| 1 | Chair | Put a mine in the bottom left of the map: where is it on the TV? | 2026-12-22: somewhere else: the console counts from the middle of the map, the page counted from its corner. Fixed, to be seen again |
| 2 | Chair | Is the arena on the phone the one on the TV, from the first round on? | 2026-12-22: no, a simpler one in round 2: the page showed the tutorial's map. The app goes by the round alone, from 1. Fixed, to be seen again |
| 3 | Trappy | Put a trap in a corner: the same corner on the TV? Are the players where they should be? | |
| 4 | Auction | Is a bid of 0 taken? Do the lots have pictures and names? | |
| 5 | Secret | Does the call ring, does the fox talk, does the game go on after the call? | 2026-12-22: ANSWER did nothing. The console only says that the fox rings, the phone goes through the rest by itself: fixed, to be seen |
| 6 | any | Player choice: does the sabotage hit whom you picked? | |
| 7 | Hot, Rocket | Does giving a part away work? | |

## Frantics, level by level

"Old controller" means played on 2026-12-21, before the present screens.
Change the state after a session to: works, bug (say which) or open.

| Level | Controls | State |
|---|---|---|
| Cust (lobby) | shake, animal | 2026-12-22: joined, picked an animal, shaken out; two layout bugs fixed, to be seen again |
| Ice | tilt, button, sabotage | 2026-12-22: played. After being knocked out there was no choice of whom to sabotage (the console only says "out", the choice is the phone's own): fixed, the console took the choices (also in Flap and Final); whether they hit the one picked, to be seen |
| Walk | fox's tip, button | 2026-12-22: played. The tip had no words (only a key comes): fixed, to be seen |
| Final | tilt, button, bid, sabotage | 2026-12-22: played to the end. The sabotage timer started over when somebody dropped out, and so did every other control: fixed, to be seen |
| Flap, Psycho, Pass | shared controls only | 2026-12-22: played, nothing reported |
| Jog, Bouncy | shared controls only | old controller; Jog came up once on 2026-12-22 |
| Bike, GTBasic, Heavy, Kings, Lock, End | shared controls only | never |
| Chair | launcher, mine map | 2026-12-22: played; direction, map and mine spot were wrong, fixed, to be seen again |
| Hot, Rocket | giving parts away | never |
| Auction | lots and bids | 2026-12-22: the console dropped the phone each time: the page's answer to a list of two scenes was cut short. Fixed: the phone stays and the game goes on after the auction |
| Chu | tilt, held button | 2026-12-22: no parachute button (a screen the page did not know). Fixed: the button showed and the console took the press. The app's picture of the bomb one carries is not shown |
| Trappy | trap grid | never |
| Secret | phone call | 2026-12-22: rings, could not be answered; fixed, to be seen |
| Prison | text only | never |

## The other games

| What | State |
|---|---|
| That's You! | played; not since the games were split into folders |
| Knowledge is Power | never through the bridge |
| Two phones | 2026-12-22, Frantics: a whole game, no phone dropped out. The second one could not join at first: the console numbers its connections and the bridge always answered as number 1. Locking the screen and coming back: open. After that fix Frantics takes several phones from one address (joined twice from one, up to the lobby) |
| Three or four phones, any game | never |
