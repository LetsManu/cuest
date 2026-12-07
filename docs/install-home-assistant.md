# Installing Cuest in Home Assistant

This guide is for you if you are not a developer. Follow the steps in order.
It takes about 20 minutes. You need a PC or NAS that stays on (for the Cuest
server) and a working Home Assistant with HACS (the Home Assistant Community
Store integration) installed.

## Part 1: Start the Cuest server

Pick one option. On a NAS with Portainer, use Option A: it also keeps Cuest
up to date for you.

### Option A: Portainer (recommended for NAS)

This works on TerraMaster TNAS (TOS 6) and other NAS with Portainer on Intel/AMD
(x86-64) models. On an ARM NAS use Option C (build from source) instead.

1. In the TOS File Manager, create the folder `/Volume1/DockerAppsData/cuest`.
   Cuest stores its data there.
2. In Portainer open **Stacks**, then **Add stack**.
3. Name it `cuest`. As build method choose **Repository**.
4. Fill in:
   - Repository URL: `https://github.com/LetsManu/cuest`
   - Repository reference: `refs/heads/main`
   - Compose path: `deploy/portainer/docker-compose.yml`
5. Under **Environment variables** add:
   - `CUEST_TZ` = `Europe/Vienna` (your time zone)
   - `CUEST_DATA` = `/Volume1/DockerAppsData/cuest`
6. Turn on **GitOps updates**, choose **Polling** with an interval of
   `5m`, and turn on **Re-pull image** so a new `:latest` image is pulled
   whenever it changes.
7. Click **Deploy the stack**.

Check that it runs: open `http://<NAS-IP>:8787/api/health` in a browser. You
should see `{"ok":true,...}`.

The bridge secret is the file `/Volume1/DockerAppsData/cuest/bridge-secret`
(the server writes it as `bridge-secret` inside its data folder on first
start). Open it in the TOS File Manager and copy the text. You will paste it
into Home Assistant in step 12. When you set up the Home Assistant
integration, the server address is `http://<NAS-IP>:8787`.

One thing to know the first time: the image is published to GitHub's
container registry as `ghcr.io/letsmanu/cuest-server`. The publish workflow
links the package to the public repository, but GitHub can still create a new
package as private. If Portainer says it cannot pull the image, the repo
owner opens GitHub, Profile, **Packages**, `cuest-server`, **Package
settings**, **Change visibility**, and sets it to **Public**. This is needed
only once.

### Option B: TerraMaster Docker Manager

In Docker Manager open **Project**, create a new project named `cuest`, and
paste the content of `deploy/portainer/docker-compose.yml` from the
repository. Replace the `${...}` values with your own: your time zone and the
data folder (create it first in File Manager). Start the project, then check
and find the secret as described in Option A. This option does not update
itself; pull the image again when you want a new version.

### Option C: Docker Compose from source

1. On the PC or NAS that stays on, install Docker (with Docker Compose).
2. Get the Cuest files. On <https://github.com/LetsManu/cuest> click the green
   **Code** button, then **Download ZIP**, unzip it and open a terminal in that
   folder. (If you know git, `git clone https://github.com/LetsManu/cuest`
   does the same.)
3. Copy `docker-compose.example.yml` to `docker-compose.yml`. Open it and set
   `CUEST_TZ` to your time zone, for example `Europe/Amsterdam`.
4. Start the server:

   ```
   docker compose up -d
   ```

5. Check that it runs: open `http://<your-pc-or-nas>:8787/api/health` in a
   browser. You should see `{"ok":true,...}`.
6. Find the secret. Cuest made a password (the "bridge secret") the first time
   it started. Show it with:

   ```
   docker compose exec cuest cat /data/bridge-secret
   ```

   Copy it. You will paste it into Home Assistant in step 12.

## Part 2: Install the Cuest integration

7. In Home Assistant open **HACS**. Click the three dots in the top right and
   choose **Custom repositories**.
8. Paste `https://github.com/LetsManu/cuest`, choose the category
   **Integration**, and click **Add**.
9. Find **Cuest** in HACS, click **Download**, then restart Home Assistant
   (**Settings → System → Restart**).
10. Go to **Settings → Devices & services → Add integration** and search for
    **Cuest**.
11. Enter the server address, for example `http://192.168.1.20:8787` (the
    address of your PC or NAS, with port 8787).
12. Paste the secret from step 6 and click **Submit**.

## Part 3: Tell Cuest who is who

13. On the Cuest integration click **Configure** and choose
    **People and their phones**. Tick the people who play, then continue.
14. Cuest now asks **Phone for <person>** once for each person. Pick that
    person's iPhone so Cuest can send them notifications, or pick
    **No phone** if they should not get any.
15. Click **Configure** again and choose **Devices found in your home**. Cuest
    suggests the appliances it recognised (washing machine, dishwasher and so
    on). Tick the ones you want to turn into quests.

## Part 4: Add the card to your dashboard

16. Open the dashboard you want, click the pencil (**Edit dashboard**), then
    **Add card**.
17. Search for **Cuest** and pick it. If you want a card for one person,
    switch to the code editor and add `person: person.your_name`. Click
    **Save**.

The card shows your hero (wearing your outfit), level, XP bar, gold and your
open quests, each with a **Done** button.

Cuest also ships the Arcane Hearth cards (header, orbs, quest board, rooms,
bard and more). They load automatically with the integration; there is nothing
to install. Ready-to-paste dashboards, the matching theme and every option are
in [arcane-dashboards.md](arcane-dashboards.md).

Note: **Done** on the card (and ticking a quest in the to-do list) credits the
player linked to the Home Assistant user who is logged in. On a shared wall
tablet, log in as the person who did the quest, or use their phone.

## Open Cuest

Cuest adds its own page to Home Assistant.

1. Open **Cuest** in the Home Assistant sidebar (the list on the left). The
   same entry is in the Home Assistant app on the iPhone, from anywhere Home
   Assistant is reachable.
2. If your Home Assistant user is not linked to a player yet, Cuest asks
   **Who's playing?**. Pick your hero. This device remembers it.
3. To play as someone else, use **Switch player**. It only shows when there is
   more than one player.

A family member whose Home Assistant user is linked to a player (through their
person) always plays as themselves. A shared account with no linked person,
such as a wall tablet, can switch between players.

People who are not Home Assistant administrators can play (finish quests) and
shop, but they cannot change settings.

## House treats

A house treat is something in your home that a player can buy with gold, for
example a movie-night scene or the gaming PC.

1. Go to **Settings → Devices & services → Cuest → Configure** and choose
   **House treats**.
2. Pick the scenes, scripts, switches or input booleans that may be treats.
3. For each one, give it a name and a price in gold (5 to 1000, in steps of 5).

Cuest can only switch on exactly the things you picked, and it can only turn
them on. It never turns anything off.

### A treat that lasts for a set time

Because Cuest only turns things on, make a script that also turns it off again.
For "Gaming PC for 1 hour":

1. Go to **Settings → Automations & scenes → Scripts → New script**.
2. Add three actions: turn on `switch.gaming_pc`, wait one hour, turn off
   `switch.gaming_pc`. In YAML it looks like this:

   ```yaml
   mode: queued
   sequence:
     - action: switch.turn_on
       target:
         entity_id: switch.gaming_pc
     - delay: "1:00:00"
     - action: switch.turn_off
       target:
         entity_id: switch.gaming_pc
   ```

   `mode: queued` means buying the treat again while it is still running adds
   another hour after the current one, instead of being ignored.
3. Save it with a clear name, then pick that script under **House treats**.

If Home Assistant is not connected to Cuest, the shop shows a message and no
gold is spent.

## The shop

Open **Shop** in the Cuest page. It has four tabs: **House treats**,
**Wardrobe**, **Village** and **Helpers**. Gold is never taken away. It is only
spent when you buy something.

- **House treats**: your own treats from above, at the prices you set. They can
  be bought again and again.
- **Wardrobe** (buy once, then **Wear**; the worn item shows **Wearing**):
  Ember hood (40 gold), Night-sky hood (70), Teal scarf (25), Golden broom (80).
  Your outfit shows on your hero, also on the dashboard card.
- **Village** (buy once, then **In village**): Village lantern (30), Flower bed
  (20), Village cat (60), Little fountain (90).
- **Helpers** (can be bought again):
  - Rest-day token (50): saved for later. It covers a day you could not play,
    so your streak keeps going (see Streaks and rest days below).
  - Mystery chest (40): half the time a wardrobe item you do not own yet,
    otherwise 20 to 80 gold. If you own all wardrobe items, you get gold.
  - Double XP hour (70): quests you finish in the next hour give double XP
    (gold stays the same). Buying again adds another hour.

## Celebrations (optional)

Cuest can flash your lights when someone finishes a quest. Go to
**Settings > Devices & services > Cuest > Configure > Celebrations**.

- **Celebration lights**: pick up to 20 lights. They flash briefly when a quest
  is done and for longer on a level up.
- **Sprint scene** (optional): a scene that switches on when a power sprint
  starts. When the sprint ends, the lights flash to celebrate.

If a light or scene is unavailable, Cuest simply skips it. A problem with your
lights never stops a quest from being finished or its reward from being given.

Sounds are played in the Cuest page itself. Use the **Sound** button there to
switch them on or off. If you would rather have sounds from your own speakers,
automations can listen for the `cuest_quest_done` and `cuest_level_up` events.

## Energy dice

Not sure where to start? Tap **Energy dice** in the Cuest page, say how your energy
is (**Low**, **Okay** or **High**) and tap **Roll**. Cuest picks a waiting quest
that fits. Tap **Another** for a different one.

If nothing matches your energy, you get the closest fit. If there are no quests
at all, Cuest suggests a tiny one: "Quick tidy: put 5 things back where they
belong" (2 minutes, 10 XP) that you can start right away. A quick suggestion
gives a small flat reward: its 10 XP and a little gold, and it counts for your
streak, but it has no bonuses, loot or chest-key progress and is never the
Quest of the day. When a real quest is waiting, Cuest asks you to roll again.

## Power sprint

A power sprint is a timed burst of effort. Pick **5**, **15** or **25** minutes
and start.

- You earn 2 XP for every minute of the sprint.
- Jotted down something small you did along the way? Quick-log it for +5 XP
  each, up to 10 per sprint.
- Quests you finish during a sprint give their normal rewards on top.
- You can end a sprint early and keep what you have earned: the XP counts for
  the whole minutes that passed.
- When the time is up the sprint finishes on its own with the full XP. Sprint
  XP counts like any other XP, level-ups included.

## Streaks and rest days

Finish at least one quest on a day and that day counts toward your streak.

- Every week you get **1 free rest day**. A day off is covered automatically
  and your streak carries on.
- After that, a rest-day token covers each further quiet day (buy them in the
  shop).
- If neither is available, the streak starts again from 1 with a friendly
  "New streak started, welcome back!" Until then the streak shows 0. Your best
  streak is always kept, and nothing is ever taken away.

## Quest of the day

Each day one waiting quest is picked as the **Quest of the day**. It is marked
in the quest list. Finishing it adds a bonus of **2 times the quest's XP** (so
three times in all, before other bonuses), and it always drops a piece of loot,
as long as there's something left to find.

## Loot and chests

- **Loot**: every finished quest has a 25% chance to drop an item you do not
  own yet (always for the Quest of the day, as long as there's something left
  to find). Some items can only be found this way: the Starry cloak, the Mossy
  broom and the Sleepy owl.
- **Chest keys**: every 5th quest you finish gives you a chest key. A key opens
  a mystery chest for free, with the usual chest rewards: when you have a key,
  an **Open chest** button appears on the village page.
- **Collection book**: open **Hero** to see every item. Items you have found are
  shown, the rest wait as a "?" with a hint where to look.

## House automations

Cuest comes with Home Assistant blueprints for everyday house routines: bin
days, laundry, fresh air, heating while a window is open, the robot vacuum,
leaving home, the evening wind-down, the smoke alarm and a daily device care
check. Most of them work in plain Home Assistant too; with Cuest they also
turn the chore into a quest. The daily quest nudge and the weekly recap send
notes about your Cuest quests. How to import them and what each one does:
[House automations](automations.md).

Before you import them, bring Cuest up to date on both sides:

1. **Update the server.** Wait until GitHub's *Publish server image* run for
   the new version has finished. With Portainer (Option A), open the `cuest`
   stack, click **Pull and redeploy** and turn on re-pulling the image in the
   dialog. (A GitOps poll can redeploy before the new image is published, so
   do this once after the publish run, even with GitOps updates on.) With
   Option B, pull the image again and restart the project; with Option C,
   get the new files and run `docker compose up -d --build`.
2. **Update the integration.** In **HACS**, open **Cuest**, download the
   update, then restart Home Assistant.
3. **Check.** In **Developer tools → States**, open
   `sensor.cuest_open_quests`. It should show a `stats_day` attribute (with
   today's date). If it does not, the server or the integration is still the
   older version, and the blueprints skip their Cuest steps until both are
   updated.

Cuest's time zone (`CUEST_TZ`) must be the same as Home Assistant's, or the
daily quest nudge and the weekly recap stay quiet.

## Optional: finish a quest with an NFC tag

Stick an NFC tag on, for example, the dishwasher. Scan it once with the Home
Assistant app so it is registered, then:

1. Import the blueprint: open
   **Settings → Automations & scenes → Blueprints → Import blueprint** and paste:
   `https://github.com/LetsManu/cuest/blob/main/blueprints/automation/cuest/nfc_complete_quest.yaml`
2. Create an automation from it. Enter the tag's ID and the exact title of the
   quest (for example "Empty the dishwasher").
3. Scanning the tag now completes that quest. The quest is credited to the
   first Cuest player (Home Assistant automations do not say who scanned the
   tag), unless you pick a person in **Credit to**.

The blueprint can also finish house-automation quests by key (for example
`waste:*` for the bins), and there is a button version. See
[House automations](automations.md#finish-a-quest-with-an-nfc-tag).

## When something goes wrong

**"Could not reach the Cuest server"**
Home Assistant cannot open the address you entered. Check that the server is
running (`docker compose ps`), that the address and port 8787 are right, and
that the PC or NAS is on the same network as Home Assistant. Open
`http://<address>:8787/api/health` in a browser to test it.

**"The Cuest secret does not match" (a repair in Settings)**
The server rejected the secret Home Assistant has. Show the right one with
`docker compose exec cuest cat /data/bridge-secret`. Then go to **Settings →
Devices & services → Cuest**, remove the integration, and add it again
(steps 10 to 12) with that secret.

**The card is missing from the card list**
Reload the page with the browser cache cleared (Ctrl+F5). On the phone app use
**Settings → Companion app → Debugging → Reset frontend cache**.
