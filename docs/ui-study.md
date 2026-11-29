# Interface study: what the games we compete with do, and why it works

Started 29 November 2026. Written game by game from guides, wikis, patch notes, reviews and design talks, then turned into a catalogue of patterns and a gap list against Starfall.

## 1. Infinite Lagrange (NetEase, 2021): the design target

**What players praise:** the 3D fleet battles and the feeling of scale; the ship detail; an active, helpful community.
**What players criticise, consistently:** a cluttered interface where it is hard to find basic information; fleet management that takes too many taps; awkward fleet pathing; moving several fleets at once is cumbersome; a steep early learning curve. NetEase has spent patches on fleet UX ("Ship Dispatch" in Ship Management, a Recommended Lineup page).

**Interface facts**
- **Operation circles.** All map work happens inside circles the player places: tap "create operation" in empty space, or select a target and pick an action that prompts a circle. Targets inside a circle list on the left with status (for a belt: the resource totals). The base's circle cannot be removed. Circle count is capped (5 at start) and raised by base upgrades. Long trips are chained through several circles; ships inside a circle can warp to others.
- **Tap anything, get its verbs.** Blank space → "Relocation"/"create operation"; enemy fleet, structure or city → "Action"; belt or structure → "Garrison", which asks for a plan and a fleet.
- **Quick formation / temporary fleets.** A task prompts for a fleet; the player can pick a saved fleet or assemble a temporary one on the spot. There is a "send all ships" emergency option.
- **Orders in transit.** Fleets under way accept some orders (return to base).
- **Automation the player sets once:** utility ships mine until full, return, unload and go back until the deposit is gone. Fleets can be set to patrol a region, and to reinforce depleted fleets.
- **Ship screen:** command points top left (the fleet size budget). Three rows by role in formation. "Emergency Evasion": a ship at zero hull retreats to base for repair instead of dying.
- **Base:** three districts (Central: commands and trade; Port: ship and resource caps; Industrial: building ships and the warehouse). Two upgrades at once. The warehouse makes renewable boosts ("Speedups", "Prefab Modules", capped at 40).
- **Research** as "tech files", two at once; failed upgrades raise the next chance.
- **Damage table per ship** against every target type, visible in the ship view.
- **Peace shield:** 48 h for new bases; a manual 3 h shield on a 5 h cooldown that also stops your own attacks.
- **Profile:** emblem built from logo plus background; an Archive tab of lore entries read later.
- **Battle reports** are the first thing players are told to read on login.
- **Unions:** 100 members, ranks with permissions, territory, city buildings that boost members, allied fleets garrisoned in a member's base, relations set by leaders.

**Why it succeeds:** scale and spectacle are the hook; the operation circle makes a huge map manageable (work is local, visible and bounded); automation turns mining into a set-and-check loop that fits mobile sessions; unions give the reason to stay.
**Where it loses players:** density of icons without hierarchy; multi-step fleet orders; learning cliff.

**Lessons for Starfall:** keep the tap-anything-get-verbs model (we have it); add "send several fleets at once" and saved fleet presets as first-class; make the first screen hierarchical (one obvious next action) where Lagrange is a wall of icons; set-and-forget automation with a visible loop; a battle report inbox read first on login.

## 2. EVE Online (CCP, 2003–): the player economy and the information interface

**What makes it work:** EVE treats the interface as the cockpit. Everything in the world is a listable, filterable, right-clickable object, and everything on screen is a window the player arranges. It scales from one ship to a 3,000-player fleet fight because the overview and the selected-item window abstract space into tables and verbs.

**Interface facts**
- **Neocom** (left edge): portrait (character sheet; a skill-training bar under it, hover shows the skill, click opens the queue), then 17 default buttons (Channels, Inventory, People & Places, Mail, Fitting, Market, Industry, Corporation, Fleet, Map, Ship Tree, Assets, Wallet, Store, Opportunities, Help, Project Discovery). The **E menu** above the portrait is the full tree of every window, so the Neocom can be customised freely without losing anything: drag from the tree to add, right-click to remove, make named groups with a two-letter abbreviation, overflow goes to "More". Buttons for open windows show as open; clicking an open window's button brings it forward, clicking again minimises it. **Blinking** icons mean "something changed here" (new mail), and blinking can be turned off.
- **Overview:** the master list of everything in space, with tabs, user-built filters ("presets" renamed "Filters" because players didn't understand the word), per-tab columns (distance, type, name, velocity, standing), sort by any column, and since 2022 several overview windows at once. It cannot be closed in space, only minimised.
- **Selected Item window:** the current target with its verbs as icon buttons (approach, orbit, keep at range, warp to, lock, look at, show info).
- **Right-click anything, anywhere** (in space, in lists, in chat links, on names) for the same context menu. "Show Info" on anything opens its full card.
- **Info panels** (top left): Route (next system, coloured security squares, waypoints, destination), Location, Missions, Agency. Toggled by icons; each has its own menu.
- **Chat:** channels as tabs that can be dragged out into their own windows; drag any item, name or place into chat to make a clickable link; right-click a name to start a private conversation; Local lists everyone in the system with a compact member list option. Rookie Help channel for new accounts' first 30 days.
- **Pointer tool:** a link that, when clicked, highlights the matching interface element on the reader's screen ("click here" in help).
- **Window management (Photon UI, 2022–23):** one design system for buttons, tabs and headers; tabbed headers; calmer inactive windows; compact mode for combat windows; stack or merge windows; window margin size setting; hover resize indicators; separate transparency for light windows; auto UI scaling on resolution change; higher-contrast security colours.
- **A lesson CCP learned the hard way:** they moved minimise and close into a sub-menu in compact mode, and reverted it after usability complaints. Window controls stay visible at the top level. Players also asked for a modifier key to toggle window gluing and for the ability to lock window positions.
- **Autopilot route:** set destination from any system's context menu or People & Places search; waypoints by "+"; remove by right-click.
- **Esc menu:** settings, hotkeys, exit.

**Lessons for Starfall:** (1) a full catalogue menu beside the shortcut rail, so the rail can stay short; (2) "show info" on every object, from every list; (3) linkable objects in chat; (4) blinking/badged rail icons for "something changed"; (5) a filterable overview list of everything nearby, as an alternative to hunting on the 3D map; (6) never bury minimise and close; (7) UI scale and transparency settings.

## 3. EVE Echoes (NetEase/CCP, 2020): EVE on a phone

**What makes it work:** it keeps EVE's depth while making every interaction the same gesture: tap for a radial or context menu of verbs, tap-and-hold for info. A reviewer said every menu follows the same tap pattern, which gives the interface a uniform feel. Controls described as "smooth and precise in this heavily menu-based game".

**Interface facts**
- Circular ship HUD centre screen: shields, armour, capacitor, speed, with rig buttons beside it for the thumb.
- Overview as a collapsible list on the right edge; tapping an entry gives warp, mine, lock, loot.
- Tapping an object in space opens a **radial action menu**; tapping and holding opens its **info panel**.
- **Easy Lock**: one tap locks several targets while lock slots are free; manual targeting stays for veterans.
- **Auto-orbit** a target so the player manages modules rather than piloting; **autopilot** to destination.
- Mining simplified into a daily gathering loop.
- An assistant character teaches the overview first, then station, character, inventory, fitting, skills, then combat; advanced tutorials later (mining, combat, manufacturing, corporations). The assistant **stays bottom-left for on-demand help** after the tutorial.
- Skill queue of three that runs while logged out; HUD shows how many players are nearby.

**Where it falls short:** once the tutorial ends "you are on your own", and many systems "are not inherently intuitive". Some players want free piloting and controller support.

**Lessons for Starfall:** we already use tap and hold; adopt hold = info consistently everywhere (we currently use hold for orders); a persistent help companion after the tutorial; one-tap "do the obvious thing" buttons (Easy Lock) beside the manual path; a count of nearby players on the HUD.

## 4. Stellaris (Paradox, 2016–): running an empire without losing track

**What makes it work:** a lot of simultaneous state, made manageable by three always-visible surfaces: the **top bar** (every resource with its net rate; hover breaks the rate into sources), the **outliner** (everything you own, grouped and collapsible; click to select, double-click to centre the camera), and the **alert row** (things that need you, as icons along the top). Depth is pushed into **nested tooltips**: hover a term inside a tooltip to open its own tooltip, and lock it to read. That lets one screen stay simple for a beginner while holding expert detail.

**Interface facts**
- **Alerts:** square alerts stay until the situation changes or the player right-clicks to dismiss; round ones fade on their own; colour is urgency (red very urgent, orange somewhat, green informational); clicking an alert jumps to the thing. Players warn that blinking alerts on the map become overwhelming when many fire at once.
- **Situation log (redesigned in 4.4, 2026):** the old log had "navigation, ordering, grouping and hierarchy" problems (first contacts piled at the top, a critical deficit at the bottom). The redesign: collapsible categories ordered by urgency: Tutorial and Crises, then **Priority (pinned by the player)**, then Urgent (deficits, time-sensitive), then Empire Concerns, Precursors, Developments. Numerous-but-important entries (first contacts, dig sites, anomalies) move to a separate **Findings** tab so they stop crowding the log.
- **Message settings:** per event type, the player chooses pop-up, pause, notify or ignore.
- **Expansion planner:** a sortable table of every place worth colonising with the numbers that matter, instead of hunting on the map.
- **Outliner** criticised by players as "embarrassingly bad at showing all your ships and planets" when it grows; the answer was collapsible lists and filters.
- **Left menu** of screens with hotkeys; speed controls top right with pause.

**Lessons for Starfall:** (1) every resource in the top bar shows its net rate and a breakdown on hover; (2) an alert row of "needs you" items with urgency colours, click to jump, right-click to dismiss; (3) a situation log/journal grouped by urgency with pinning; (4) nested tooltips for depth without clutter; (5) per-message settings; (6) planner tables (where to mine, what to reclaim next) as an alternative to the map.

## 5. Mobile 4X: Rise of Kingdoms (Lilith, 2018), Whiteout Survival (Century, 2023), Lords Mobile, State of Survival

These set what most phone strategy players expect before they ever see Starfall. Rise of Kingdoms is a $2B game with about 41% day-1, 20% day-7 and 9% day-30 retention, near the top of the genre. Whiteout Survival is praised for a **clean UI, "much cleaner than many of its cluttered peers"**, and criticised for spending pressure.

**The home screen everyone copies**
- **Top left: avatar** (tap = profile; shows power, level, VIP). **Top: resources** with "+" to get more. **Top right: shop and events**. **Left edge: the current quest** ("chapter" or recommended task) with a **Go** button that takes you to the exact building or map tile and highlights what to tap. **Bottom: main navigation** (city/map toggle, heroes, items, alliance, mail). **Bottom strip: the last chat line**, tap to open full chat.
- **Queues on the side:** builder slots and marches as small rows with timers; tap to speed up, recall or view. A **"free" button appears on timers under a few minutes**. An **alliance "help" button** floats when allies can shorten your timers with one tap.
- **Red dots with counts** on every button where something is new or claimable, cascading down to the exact item. Used well, they are wayfinding; used badly (fake dots on the store on day 2) they read as manipulation and reviewers call it out.
- **Event centre:** a calendar of server, regular and upcoming events; something to aim at every day.
- **Mail** by category: system, reports (battle and scout reports with full breakdowns), alliance, personal; claim-all.
- **Map tools:** search for a tile type and level, bookmarks of coordinates, "go to coordinates", march preview with travel time, recall.
- **Progression gates:** the city hall level is the player level and unlocks features one at a time, so the first hours show only a few buttons.
- **Push notifications** for timers finished, with the player's title in them.
- **Player-friendly touches reviewers single out:** syncing hero levels to your top five (less grind); only one pop-up offer in seven days ("refreshing").

**What loses players:** walls of icons; pop-up offers on login; fake red dots; shields that expire and raids that erase weeks offline; power creep.

**Lessons for Starfall:** (1) avatar top-left/top-right with level and power; (2) a single "current objective" strip with a **Go** button that opens the exact screen and highlights the control; (3) cascading badges with counts, never on the store unless something is actually free; (4) queue rows with timers and actions on the map edge; (5) a one-line chat strip that expands; (6) mail with report categories and claim-all; (7) unlock features progressively so the first session shows few buttons; (8) map search and bookmarks.

## 6. Star Trek Fleet Command (Scopely, 2018): the closest mobile space 4X

**What makes it work:** Star Trek, plus a station-and-ships loop that is simple to read: a few drydocks, each one ship; you send ships to mine and fight in systems; the station grows. Main story missions gate features in order.

**Interface facts**
- **Four views** switched by two round buttons bottom right: Station Interior, Station Exterior, System, Galaxy. A **home** button (house icon) centres on your station.
- **System view:** tap any point to send the selected ship; tap objects (mining nodes) to see what your ship can do with them. **Filters** for Mining, Hostiles, Hazards.
- **Ship bar at the bottom:** one portrait per ship; tap opens the fleet window with **LOCATE** (camera jumps to the ship) and **RECALL** (home now). **Z's on a ship icon mean it is idle.**
- **Galaxy view:** systems and lanes; ships in warp shown centred on the selected one; locked systems until warp range is upgraded; ships in warp cannot be attacked.
- **Missions:** Main Story (yellow border, pinned to the top), Faction, Daily.
- **Avatar top left** opens settings, support, player ID. Power and premium currency beside it.
- One building queue and one research queue to start, more bought.
- Disliked: early complexity ("might seem overwhelming"), a confusing Items menu, "discouraging" research trees, heavy timers.

**Lessons for Starfall:** a ship bar with LOCATE and RECALL per ship; **idle markers** on any ship doing nothing; map filters by layer; a home button; story missions pinned and coloured.

## 7. Sins of a Solar Empire II (Ironclad/Stardock, 2024): one map from the solar system down to a hull

**What makes it work:** real-time fleets over a whole star system, with **strategic zoom**: models give way to icons, then to fleet icons, as the camera pulls back (players asked for this explicitly, Supreme Commander-style); the **empire tree** down the left lists every planet and fleet with status and progress, click to jump. One player called it "the best UI I have seen in years", praising the fleet panel that shows incoming, queued and waiting ships.

**Criticism:** "everything blends in and is very hard to read" compared to Sins 1; icons nobody can decode without hovering ("you have to constantly look up the descrips"); reaching ship-level detail takes a lot of zooming; zoom-to-cursor off makes the camera hard to use.

**Lessons for Starfall:** at our new 60× scale we need proper **strategic zoom tiers** (hull → ship marker → fleet marker → cluster count), labelled icons not icon soup, an empire tree/outliner of everything owned with progress bars, zoom to cursor, and a quick "zoom to selection".

## 8. X4: Foundations (Egosoft, 2018–): automation by delegation

**What makes it work:** the player builds an empire by **delegating**. A ship becomes a commander; others are assigned to it as subordinates with a role (defend, mine for, trade for, attack with), and an order to the commander moves the whole group. **Repeat Orders** turn a custom sequence (buy here, sell there; mine here, unload there) into a loop the ship runs forever. Each ship has an **order queue** shown on the map and editable. **Default behaviours** (auto-trade, auto-mine) for hands-off ships. Right-click on the map gives orders to the selection.

**Pain points players raise:** repeat orders cannot be copied to subordinates ("mimic" doesn't carry them), so players ask for "copy orders to these ships"; subordinates sometimes revert to escort; mods exist just to manage fleets.

**Lessons for Starfall:** (1) **standing orders/loops** per ship or fleet (mine at X → unload at Tallow → repeat; patrol A ↔ B; escort); (2) an **order queue** per ship, visible and editable (shift-click to queue); (3) **copy orders to selection**; (4) fleets with roles for members.

## 9. Homeworld (Relic, 1999 / Remastered 2015 / Homeworld 3, 2024): readable 3D fleet command

**What makes it work:** fleets in full 3D stay readable through the **Sensors Manager**, a zoomed-out tactical view (one key) where every ship is a coloured blip and orders work exactly as in the normal view; **formations** (wall, sphere, claw, delta, broad) and **tactics** (aggressive, defensive, evasive) as one-key toggles on the selection; **focus camera on selection** (one key); **move with height** (hold a modifier to set altitude); group hotkeys (Ctrl+number to bind, number to select, double-tap to jump the camera). The build and research managers are full-screen with queues.

**Lessons for Starfall:** a one-key tactical view toggle; focus-on-selection key; control groups; formation and stance as one-tap toggles on a fleet; a 3D move gizmo for height when we let ships leave the plane.

## 10. Albion Online (Sandbox Interactive, 2017): a full player economy, cross-platform

**What makes it work:** almost everything is player-made; one account plays the same world on PC and phone with one interface. The **market** is two halves everyone understands: **sell orders** (take the cheapest now) and **buy orders** (name a price and wait); filling someone else's order is the plain Buy/Sell button, placing your own is the advanced option beside it. Markets are **local per city**, so prices differ and hauling is a profession. The **Black Market** generates buy orders from monster kills, tying PvE to crafting. Fees are shown before you confirm (setup fee plus sales tax).

**Lessons for Starfall:** our market needs buy orders as well as listings; show the fee and the net before confirming; show price history and the cheapest current listing at a glance; one interface that works on touch and mouse.

## 11. Distant Worlds 2 (CodeForce, 2022): a 4X "you can play in your sleep"

**What makes it work:** every system can be **automated or manual, per category** (colony ships, construction, research, fleets, diplomacy, weapon choice), set in one **Policy** screen, and overridden per ship or fleet. Players run the parts they enjoy and delegate the rest. Fleet postures (attack, raid, invade, defend) and auto-response range (nearby, location, system) are settings, not micromanagement.
**Pain:** the number of automation combinations makes bugs hard to reproduce; some automation is all-or-nothing when players want per-slot preferences.

**Lessons for Starfall:** an **automation panel** (auto-repair on return, auto-resume mining, auto-sell surplus over a threshold, auto-accept matching contracts) with per-ship overrides; fleet **posture** as a setting; every automated action logged so the player can see what it did.

## 12. Elite Dangerous (Frontier, 2014–): what a map redesign can break

The 2021 Odyssey release rebuilt the galaxy and system maps and drew one of the largest UI backlashes in the genre. Players' specific complaints, each one a rule:
- The redesign **added clicks** to things players did constantly ("many more clicks to do the same things").
- List entries (bookmarks, bases, planets, search results) **could not plot a route directly**: anything listed must carry its main verb.
- **Filters nested too deep** to work as a legend while looking at the map.
- **No exit button** on the map; Back went to a side panel instead of back to flying.
- **Removed lower-priority information** players relied on (friends' names on the galaxy map, carrier owner on the system map, distance to bodies).
- A **modal** bookmark dialog that blocked the map behind it.
- Every icon recoloured orange/yellow, so colour stopped meaning anything.
Some players defended it as "unfamiliar, not bad", a reminder to ship big UI changes gradually and keep old affordances.

**What still works in Elite:** the left/right cockpit panels (navigation, transactions, contacts on the left; ship, modules, cargo on the right; comms at the top) reached by looking or by a key, so information has a fixed physical place; the nav list sorted by distance with one-press "lock target" and "plot route"; bookmarks.

**Lessons for Starfall:** every list row carries its main verb (Go, Focus, Send); a visible exit on every full-screen view; filters shown as a legend on the map, one tap each; never remove information players use; never block the map with a modal when a panel will do; colour carries meaning, so don't paint everything gold.

## 13. Starborne (Solid Clouds, 2019–): asynchronous space strategy

**What makes it work:** orders are **asynchronous**, dispatched and then left: the server keeps playing while you are logged off. Rounds last weeks; alliances matter most. The developers merged player, alliance and sector rankings into **one politics screen**. Players called the fleet screen overloaded and crowded, and the studio redid its UI three times ("UI 3.0: the final redesign").

**Lessons for Starfall:** offline progress must be summarised on return ("while you were away"); rankings in one place; keep the fleet screen sparse.

## 14. Endless Space 2 (Amplitude, 2017): the 4X praised for its interface

Reviewers praise "slick, clean and stylish menus", "a great deal of useful information without becoming obtrusive", and tab navigation across politics, research, economy, military, trade and quests as "completely painless". The style is **thin clean lines, lots of breathing room**, each task with layouts built for it (hex research, pie charts for population, decision trees) inside one consistent visual language.
Criticism: "sometimes so busy being pretty it forgets to convey the information"; some systems **buried three or four menus deep**; the tech tree hard to read.

**Lessons for Starfall:** keep our dark, thin-line look, but put numbers first; nothing deeper than two levels from the HUD; a purpose-built visual for each screen (the crafting chain as a flow, standings as a bar, reclamation as stages).

## 15. Real-time strategy: StarCraft II, Age of Empires IV, Supreme Commander, Company of Heroes

These solved commanding many units with few inputs, and their conventions are muscle memory for strategy players on PC.
- **Control groups:** Ctrl+1–0 binds, 1–0 selects, double-tap jumps the camera there; Shift+number adds. The group bar shows the groups with unit counts.
- **Idle worker button** (StarCraft II, AoE): a corner button with a count of idle workers; click cycles through them. The most-copied anti-frustration feature in strategy games. AoE IV also has an **idle military** key and "find next building of this type".
- **Selection panel:** one portrait for one unit (with stats), a grid of wireframes for many (health on each, click narrows the selection, Shift-click removes).
- **Command card:** a grid of the selection's verbs in fixed positions, each with its hotkey letter shown on the button, so position becomes muscle memory.
- **Shift-queued orders**, shown as waypoint lines when the unit is selected. **Rally points** for new units.
- **Minimap** with pings and alerts ("your base is under attack" flashes the spot; Space jumps to the last alert).
- **Supreme Commander's strategic zoom:** scroll all the way out and units become icons on a map of the whole battle, and orders still work at that zoom. Ferry routes and factory loops as persistent orders.
- **Company of Heroes:** cover and line of sight previewed while you place a move order.
- **Supply shown next to resources** ("23/40") so the limit is never a surprise.

**Lessons for Starfall:** idle-ship button with a count (the single most valuable add); control groups on number keys with a group bar; a selection panel that adapts to one vs many; verbs in fixed slots with key letters; shift-queued orders with visible path lines; a "jump to last alert" key; strategic zoom where orders still work.

## 16. 4X: Civilization VI and VII, Galactic Civilizations IV, Master of Orion (2016)

- **The "next action" button** (Civ): bottom right, always names what needs you next ("Choose production", "Unit needs orders", "Choose research"), and clicking it takes you there. A beginner can ignore the rest of the interface because this one button walks them through every decision. The most important single pattern in the genre.
- **Unit cycling:** units needing orders are visited in turn; skip, sleep and fortify take a unit out of the cycle.
- **Lenses** (Civ VI): map overlays for one concern at a time (religion, loyalty, appeal, settler, trade). The map stays clean until you ask it a question.
- **Civilopedia:** every term links to its entry; the encyclopedia is one click from any tooltip.
- **Notifications stack** down the right; each opens its subject; dismissable.
- **Reports screen** with tabs for yields, resources, city status, trade, deals: everything as tables.
- **GalCiv IV:** fleets auto-explore; colony ships "find best planet"; a turn summary; governors with good defaults.
- **Master of Orion:** the advisor appears on first opening of each screen with a two-sentence explanation, once, and can be summoned again.

**Lessons for Starfall:** a persistent **"next" button** that names the next decision and takes you to it (the core of the flow overhaul); map **lenses** (yields, danger, routes, other players); every term linked to a codex; first-visit screen tips that appear once.

## 17. Long-running MMOs: World of Warcraft, Final Fantasy XIV, Guild Wars 2, Old School RuneScape

- **Objective tracker** at the screen edge: current objectives with progress counters, click to show on the map (WoW's tracker, FFXIV's duty list, GW2's story journal and heart tasks that appear as you approach).
- **Minimap** with tracking toggles and a **world map** with the same icons; "!" for something to take and "?" for something to hand in (the most widely understood markers in games).
- **Tooltips that compare** with what you have equipped (green up, red down).
- **FFXIV HUD Layout editor:** every element movable and scalable, saved as layouts; the main menu as a grid of icons with search; the **Duty Finder** to queue for content from anywhere; mentors marked with a crown in the **Novice Network** channel.
- **Social panel** (friends, guild, who), **mail** with attachments, **guild bank** with a log of every deposit and withdrawal.
- **Auction house** with search, filters, price per unit.
- **Old School RuneScape:** a strict fixed layout of tabs players learn once; **XP drops** floating up on every gain; level-up fireworks; a **collection log**; a **world switcher** with player counts.
- **GW2:** materials go to storage automatically, no inventory chores; **deposit all materials** from anywhere; **achievements** that point you at things to do.
- **WoW addons** show what players wanted the base UI to have (damage meters, auction price history, boss timers, cooldown displays). Blizzard later absorbed many into the base game (Edit Mode in 2022).

**Lessons for Starfall:** an objective tracker on the HUD with counters; "!" and "?" markers on sites where a contract can be taken or delivered; floating gains ("+120 cr", "+40 alloy") over ships and the top bar; move and hide panels; compare-with-current in shipyard and refit; a log for the alliance treasury.

## 18. Live-service games with deep systems: Destiny 2, Warframe, Path of Exile

- **Destiny 2 Director:** one screen per destination with activity nodes; **pursuits** tracked in a sidebar with progress bars; one power number. Removing content (the 2020 "content vault") angered players.
- **Warframe** is known for an overwhelming UI; players survive on wikis. Its later onboarding rework delays systems until they are needed. Depth without on-ramps loses new players.
- **Path of Exile:** the passive tree is famously intimidating; players use outside planners and loot filters. Players want to **filter the noise**.

**Lessons for Starfall:** introduce each system when it first matters; a codex; tracked pursuits with bars; filters on feeds and logs.

## 19. Base builders and automation: Factorio, Satisfactory, Dyson Sphere Program, Oxygen Not Included, RimWorld, Anno 1800, Frostpunk

Players spend hundreds of hours in these interfaces, so their conventions are refined.
- **Factorio:** **Alt-mode** (one key) overlays what every building holds and makes; **production statistics** per item over time ranges (5 s to 1000 h); tooltips show recipe, inputs, outputs and "made in"; an encyclopedia of every item; **pipette** picks the thing under the cursor; **alerts** ("no fuel", "output full", "under attack") as corner icons with map markers.
- **Satisfactory:** the **HUB milestones** list exactly what to deliver with progress bars.
- **Dyson Sphere Program:** production and power statistics per item and planet; logistics stations move goods between planets automatically by priority; **one continuous camera from a single belt to the star cluster**, with the interface changing with the zoom. It solves the "absurdly huge scale" problem.
- **Oxygen Not Included:** one-key **overlays** (oxygen, power, temperature, pipes) with a legend; **priority 1–9** on any task.
- **RimWorld:** an **alerts list** on the right ("Colonist needs rescue", "Low food", "Idle colonist"), each with a tooltip explaining why and a click that **jumps to the cause**; a work grid of colonists × priorities; letters for important events that stay until read.
- **Anno 1800:** a statistics screen with production vs consumption per good, red/green deltas; a trade route editor on the map.
- **Frostpunk:** one or two numbers (hope, discontent) always visible at the bottom that sum up the whole game.

**Lessons for Starfall:** an alert list that explains why and jumps to the cause (RimWorld); production and consumption per good with time ranges (Factorio, Anno); lenses with a legend (ONI); milestones with exact delivery lists (Satisfactory) for contracts and reclamation; one continuous camera from hull to system with the interface changing by zoom (DSP); one or two summary numbers always visible (Frostpunk).

## 20. Mobile games known for polish: Clash of Clans, Clash Royale, Hay Day, Marvel Snap, Hearthstone, Genshin Impact, Pokémon GO, AFK Arena

- **Clash of Clans:** the village is the menu: tap a building and its few verbs appear in a strip at the bottom (info, upgrade, train, boost). Builders visible working; timers over buildings. **Collect bubbles** over full collectors: the reward is a tap, not a menu. **Clan chat slides out from the left edge on a tab**, with donation requests inline. A guided first ten minutes with a story.
- **Clash Royale, Marvel Snap, Hearthstone:** big, juicy feedback on every action (shake, particles, numbers rolling up); a **bottom tab bar** of five destinations with the main Play button large in the centre; a **reward road** you can see ahead; **"new" badges** that clear when seen.
- **Hay Day:** sell to other players from a roadside shop with a price slider and a **suggested price**; a **newspaper** listing other players' shops; an order board with clear rewards (a contract board done well).
- **Genshin Impact:** one menu button top left opens **everything as big icons**; an **Adventurer Handbook** recommending next goals with **Go** buttons; quest markers pinned in the world; event icons top right; **lock** on valuable items.
- **Pokémon GO:** the main screen is the map; everything else is behind one button at the bottom centre; a **Today view** of daily goals.
- **AFK Arena and idle games:** a **"while you were away"** screen with a big **Collect** and a count-up; auto-battle toggle.

**Lessons for Starfall:** tap a thing → a small verb strip; collect bubbles over finished things; chat on a left tab (done); big, satisfying feedback on gains; a handbook of recommended next goals with Go buttons; a "while you were away" summary with Collect; one menu button that shows everything as big icons.

## 21. Space sandboxes: No Man's Sky, Star Citizen, Starsector, FTL, Space Engineers, OGame

- **No Man's Sky:** a **missions log with Track**, the tracked mission marked in the world and on the HUD; a **Catalogue** of every item and recipe with where to get it; **pinned recipes** that guide the next crafting step; inventories that auto-stack and sort. Hello Games recovered from a bad launch partly through years of steady UX fixes.
- **Star Citizen:** the wrist computer (mobiGlas) holds apps (contracts, map, inventory); the star map is notoriously hard to use and players use outside route tools. Diegetic interfaces look good and slow everything down. Its "inner thought" interaction (hold a key, choose a verb on the object) is a good model for contextual verbs.
- **Starsector:** pausable real-time on a sector map; tooltips with full numbers and colour-coded deltas; an **intel screen** listing every opportunity, event and bounty with a map; fleet doctrine; an autopilot toggle with the course line; consequences explained in tooltips before you act.
- **FTL:** the entire state on one screen; pause any time to give orders; every system's icon shows damage and power at a glance; the jump map shows pressure advancing.
- **Space Engineers:** block palette with **search**. Lists need search once content grows.
- **OGame (2002–):** a browser space MMO with 20+ years of players: a fixed left menu (Overview, Resources, Facilities, Research, Shipyard, Defence, Fleet, Galaxy, Alliance) and an **Overview** page showing everything happening (fleet movements with second-by-second countdowns, builds in progress). Clarity and "what's happening now" beat graphics for retention in persistent space games.

**Lessons for Starfall:** an **intel/opportunities screen** with a map (Starsector) and Track (NMS); a **codex** of every good and module with where to get it; pinned goals that guide the next step; an **Overview** of every movement and job with countdowns (OGame); pause stays prominent (FTL); search on long lists.

## 22. Communication: Discord, Slack, WhatsApp, and in-game chat in WoW, EVE and Albion

Players learn chat from apps, not games. They expect:
- **Unread counts per channel** and a **new-messages divider** with jump to latest; scroll position kept.
- **@mentions** highlighted and counted separately.
- Reply with a quote, reactions, timestamps, date dividers.
- Tap a **name** → mini profile with Message, Add friend, Block, Report.
- **Direct messages** separate from channels; **presence** (online, away, offline) as a dot on the avatar.
- **Links** to game objects shown as chips (EVE).
- Mute and block that are easy and private; report with a reason.
- On phones, chat as a full-height sheet with the keyboard pushing content up.

**Lessons for Starfall:** DMs, @mentions with highlight, presence dots, a new-messages divider with jump to latest, report, linking a site, ship or good into chat, a full-height sheet on phones.

---

# Part two: what the successful ones share

Across the forty-odd games above, the ones players praise for their interface (Civilization, Factorio, RimWorld, FTL, OGame, Clash of Clans, Endless Space 2, Whiteout Survival, Old School RuneScape) and the ones they complain about (Infinite Lagrange, Elite Odyssey, Sins II, Warframe, Star Trek Fleet Command, Star Citizen's map) differ on the same few things. None of them is graphics.

1. **The game tells you what needs you, and takes you there in one tap.** Civ's next-action button, RimWorld's alert list, Stellaris's alerts, RTS idle-worker buttons, Genshin's handbook, mobile 4X quest strips with Go. Failing games make the player hunt.
2. **Everything that's happening is visible on one surface with countdowns.** OGame's Overview, mobile 4X queue rows, Sins' empire tree, Stellaris's outliner. Players check one place on login.
3. **Return visits start with a summary.** Idle games' "while you were away", battle reports first in Lagrange and mobile 4X mail, Starborne's asynchronous orders.
4. **Anything listed carries its verb.** Elite's biggest complaint was list entries that couldn't plot a route; EVE's right-click works on every name everywhere; Albion's market rows buy directly.
5. **Few levels, few clicks.** Endless Space 2 lost points for systems three or four menus deep; Elite for added clicks; Lagrange for too many taps per fleet order.
6. **Depth goes into tooltips and a codex, not onto the screen.** Stellaris nested tooltips, Civilopedia, Factorio's encyclopedia, NMS catalogue.
7. **Systems arrive one at a time.** Mobile 4X progression gates, Warframe's onboarding rework, Master of Orion's first-visit advisor, EVE Echoes' tutorial order.
8. **Feedback is loud and specific.** Floating XP drops, count-ups, collect bubbles, shakes. Gains are seen where they happen.
9. **Groups and automation replace repetition.** Control groups, fleets, repeat orders, policies, auto-mining loops, "send all".
10. **Map clutter is solved with lenses and zoom tiers**, not by hiding information players use (Civ lenses, ONI overlays, Supreme Commander strategic zoom, DSP's continuous camera; Elite's removed information as the counterexample).
11. **Window controls stay visible and consistent.** CCP reverted burying minimise and close; FFXIV lets players move and scale everything.
12. **Chat behaves like the chat apps players use daily.**

# Part three: Starfall against the catalogue

What Starfall already has: tap/hold verbs on map and lists; a one-line hint naming the next contract step; full-screen screens with tabs; a rail with shortcut keys and badges; minimise and close everywhere; an account menu; chat bar on a left tab with unread count; fleets with formations; a message feed; interface scale; a Help page.

Gaps, ranked by how much the evidence says they matter and what they cost:

| # | Gap | Pattern source | Cost |
|---|---|---|---|
| 1 | **Needs-you list**: idle ships, full holds, damaged ships, contracts ready to settle, decisions, incursions, storage full, upgrades affordable, new contracts. Urgency colour, why on hover, tap to jump, dismiss until it changes | Civ, RimWorld, Stellaris, RTS idle button | UI only |
| 2 | **Idle-ship button with count**, cycling through idle ships; key `.` | StarCraft II, AoE, Civ | UI only |
| 3 | **"While you were away" summary** on return: income, ore delivered, contracts finished, fights, ships built, with Collect/OK | idle games, mobile 4X reports, OGame | UI only (log + ledger) |
| 4 | **Overview screen**: every ship, job, build, refine run, reclamation stage and incursion with countdowns, each row with its verbs | OGame, Sins empire tree, Stellaris outliner | UI only |
| 5 | **Objective tracker** with counters for every active contract, Show on map | WoW/FFXIV trackers, NMS Track | UI only |
| 6 | **Floating gains** over the top bar and over ships | OSRS XP drops, mobile feedback | UI only |
| 7 | **Control groups**: Ctrl+1–9 bind, 1–9 select, double-tap to focus (speed moves to + and −, as Paradox games do) | RTS, Paradox | UI only |
| 8 | **Codex** with search: every good, refined material, module, hull, site, term, with where it comes from and what uses it | Civilopedia, Factorio, NMS catalogue | UI only (content tables exist) |
| 9 | **Statistics**: income and spending by source over 1 h, 24 h, all time; ore mined by site | Factorio, Anno, Stellaris top bar | UI only (ledger) |
| 10 | **Top-bar breakdowns**: hover or tap a resource to see its rate and sources | Stellaris | UI only |
| 11 | **First-visit tips** on each screen, once, recallable | Master of Orion, EVE Echoes | UI only |
| 12 | **Map lenses**: yields, danger, routes, other players, as one-tap toggles with a legend | Civ VI, ONI, STFC filters | renderer |
| 13 | **Chat to app standard**: direct messages, @mentions, presence dots, new-messages divider, report, links to sites and goods | Discord, EVE | server + UI |
| 14 | **Standing orders**: patrol between two points, mine-and-sell loop, auto-repair on return | X4, Distant Worlds, Lagrange | sim |
| 15 | **Shift-queued orders** with visible path lines | RTS | sim |
| 16 | **Market buy orders** and price history | Albion, EVE | server |
| 17 | **Strategic zoom tiers** (hull → marker → fleet badge → count) | Supreme Commander, Sins II, DSP | renderer |
| 18 | **Move and hide HUD panels**, saved | FFXIV, WoW Edit Mode | UI |

Waves: **1** = items 1–11 (all client-side, no rule changes, biggest effect on "easy to find and use"); **2** = 12, 13, 17, 18; **3** = 14–16 (rules and server work with tests and a schema bump).
