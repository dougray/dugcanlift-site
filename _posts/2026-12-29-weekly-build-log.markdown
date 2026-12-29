---
layout: post
title:  "Weekly Build Log: A Pirate Game Takes Shape and OpenForge Learns More Printers"
date:   2026-12-29 12:00:00 -0600
---

Two projects took most of this week: **Salt Crown**, a new pirate game that went from a
design document to something you can play from start to finish, and **OpenForge**, the free
3D printing app, which learned a pile of new printers and a few better habits.

## Salt Crown: rise from deckhand to pirate king or queen

Salt Crown is a pirate career game for iPhone and iPad. You start as a press-ganged sailor or
a disgraced officer, and you work your way up through the ranks, one season at a time, until
you wear the crown. Every choice changes your story.

<figure style="margin:1.5rem 0;">
  <img src="/assets/images/blog/2026-12-29-weekly/salt-crown-poster.jpg" alt="The Salt Crown poster: the game's logo of a crowned skull over crossed cutlasses, the line Rise from deckhand to pirate king or queen, and two painted portraits, a red-haired queen and a bearded king, each in a feathered hat and gold-trimmed coat" style="width:100%;max-width:540px;height:auto;border-radius:10px;display:block;margin:0 auto;">
</figure>

You begin by signing the articles. Pick a captain, a background and a flag. The captains are
painted portraits, and each rank has its own, so the face on your screen changes as you climb.

<figure style="margin:1.5rem 0;">
  <img src="/assets/images/blog/2026-12-29-weekly/salt-crown-captain.jpg" alt="The Sign the articles screen: a painted portrait of a woman in a blue bandana with a gold earring and a long red braid, a name field reading Anne Calloway, choices for background and flag, and a Set sail button" style="width:100%;height:auto;border-radius:10px;">
</figure>

Then the story starts, and it doesn't wait for you to be ready.

<figure style="margin:1.5rem 0;">
  <img src="/assets/images/blog/2026-12-29-weekly/salt-crown-story.jpg" alt="The opening scene: You were taken from a quayside with a sack over your head. Three years on, the brig that owns you is aground and burning, and nobody is watching the longboat. Two choices: row for it and take the others with you, or row for it alone with the captain's strongbox" style="width:100%;height:auto;border-radius:10px;">
</figure>

Between scenes you sail the Salt Sea. The chart is drawn like an old one, with ragged coasts,
shallows, reefs and soundings, and each port flies the flag of the nation that holds it.

<figure style="margin:1.5rem 0;">
  <img src="/assets/images/blog/2026-12-29-weekly/salt-crown-chart.jpg" alt="The sea chart on aged parchment: twelve named ports on islands, marked English, Spanish, Dutch or pirate enclave, a compass rose, a sea serpent in the margin, and a panel with the choices End season, Honest work and Visit the tavern" style="width:100%;height:auto;border-radius:10px;">
</figure>

What came together this week:

- **Sea fights.** Tap to attack, disable a ship, board her, take her as a prize. Enemy
  squadrons grow as your fleet does.
- **Sword duels.** Every opponent has habits to learn, and you steer with a d-pad and action buttons.
- **Forts.** Assault a nation's fort, then hold it.
- **Intrigue.** Five lords, a council and a crown to scheme against. Spies, forged
  letters, treachery, and a chance to court and marry into a governor's family.
- **Ships and a shipyard.** Buy a sloop, build a fleet, take on rescue, kidnap and bounty jobs.
- **Over 400 story scenes,** and a career runs forty seasons. Oaths cost something.
- **Five named save slots,** a new-game option in the menu, and a wider layout that uses the
  extra room on iPad.

**The honest part:** I had a computer play 200 careers start to finish, and no story scene
repeated inside any one career. A career shows roughly 38 of the scenes, so there's plenty left
to find on a second run. But a computer makes simple choices, so that says nothing about how the
writing reads, and I haven't yet played every duel and sea fight by hand. Only the first set
of painted captains is in. The rest are still to come, and there's no release date yet.

## OpenForge: more printers, fewer ways to waste a print

**OpenForge** is a free, open-source app for 3D printing. It runs on your own computer or home
server, with apps for iPhone, iPad, Android, Mac and Linux. There is no account and no cloud,
and the privacy policy is short because there's nothing to collect.

<figure style="margin:1.5rem 0;">
  <img src="/assets/images/blog/2026-12-29-weekly/openforge-make.jpg" alt="OpenForge's Make screen, titled What do you want to make: cards for Describe it, From pictures, Scan it, I have a file and Find a free model, with a Connect a phone bar and a box to drop pictures or a video" style="width:100%;height:auto;border-radius:10px;">
</figure>

This week's changes:

- **A free-model library on your phone.** Search Wikimedia Commons and NASA from the iPhone or
  Android app, see who made each model and what its licence allows, and print it.

  <figure style="margin:1rem 0;">
    <img src="/assets/images/blog/2026-12-29-weekly/openforge-library.jpg" alt="OpenForge's Library screen: a search box and three filters, All, Wikimedia Commons and NASA, above a grid of free models including a skull, a puzzle globe and the Apollo landing sites, each with its maker and file size" style="width:100%;height:auto;border-radius:10px;">
  </figure>

- **Colour from your pictures.** Make a model from pictures and paint it with the pictures' own
  colours, up to four. Scanning keeps a scan's colours the same way. Tall colour prints get a
  sturdier prime tower so they stay standing.
- **More printers.** Elegoo Centauri Carbon and Carbon 2, Qidi, Sovol, the Snapmaker U1 and
  Flashforge's Adventurer 5M, 5M Pro and AD5X. Elegoo's own connection isn't encrypted, and the
  app says so in plain words.
- **One steady camera per printer,** shared by everyone watching, and a My printers list that
  covers every server your phone is paired with.
- **Safer printing.** It never sends a print twice or to a printer that's busy. An empty spool
  pauses the print and keeps Carry on instead of counting it as failed. A frozen slicer gets
  restarted. Progress, layer and time left are now honest on the Creator 5.
- **Last prints and Print again** on the phone apps.
- **Installers.** The Mac and Linux installers now rebuild themselves whenever the latest
  version passes every check. Build 3 of the iPhone and Android apps is built and heading to
  testers, and the Android app now installs on devices with no camera.

**The honest part:** I can't put every printer brand on my own bench. The new ones are built to
each maker's protocol and checked with automated tests, and some of them have never met a real
machine of mine. If you own one, tell me what breaks.

## Help me test

My Android apps are in closed testing on Google Play, and one free group opens them:

**[Join DugCanLift App Testers](https://groups.google.com/g/dugcanlift-app-testers)**

## Next week

- Finish more of the painted captains for Salt Crown, and play its duels and sea fights through
  by hand
- Get OpenForge build 3 in front of testers and fix what they find
- Collect bug reports on the new printers

Fair winds.
