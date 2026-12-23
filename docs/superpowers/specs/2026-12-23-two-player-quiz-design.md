# Two-player quiz: design

**Why:** a live quiz for two teenagers/young adults, run by a quizmaster whose screen is AirPlayed to a TV.

**What:** five rounds (logos, finish the lyric, superhero close-ups, Christmas film scenes, odd one out). Each player gets their own five multiple-choice questions per round on their phone. The quizmaster alone moves between rounds.

## Rules
- Join by QR code or six-character code, plus a name. No accounts. A phone that drops out resumes; a different phone can take over an offline player's place.
- 20 seconds a question. Right/wrong is shown at once on the phone; the player taps to go on.
- Round n is worth n x 100 points a question. No speed bonus.
- The TV shows progress only during a round. The quizmaster reveals scores, then opens the next round. "End round now" covers a player who has gone.
- A tie goes to sudden death: same question for both, a sole correct answer wins, two correct answers go to the faster. If tie-breakers run out, joint winners.
- The quizmaster's screen is mirrored, so it never shows an unplayed question or answer. Editing happens on a separate setup page.

## Constraints
- Static hosting (GitHub Pages) and a public repo: the question pack is committed encrypted, and phones receive only their current question.
- Pictures are original drawings, CC0 icon data or film stills supplied by the quizmaster; the setup page lets the quizmaster replace them.

## Approaches
1. **Static pages + public MQTT relays (chosen).** No server or account; works across Wi-Fi and mobile data. Relays carry no guarantee, so three are used at once and messages are encrypted with a key derived from the room code.
2. Peer-to-peer WebRTC: also serverless, but fails on some networks and drops when an iPhone locks.
3. Own server and database: most dependable, but an extra service to run for one quiz.
