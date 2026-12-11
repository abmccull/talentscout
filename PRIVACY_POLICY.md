# TalentScout privacy policy

Last updated November 29, 2026

TalentScout Games is the controller for the personal information we process through the game and when you contact us. You can play a career offline without creating a TalentScout account. For privacy questions or requests, email [dev@talentscout.game](mailto:dev@talentscout.game).

## Your career on this device

Your device stores your named scout, career progress, reports, notes and save slots in a local database (IndexedDB). It also stores a limited number of recovery copies, pending cloud changes, imported data mods and local leaderboard entries. Preferences and tutorial progress use local storage. You can use a nickname for your scout.

Deleting a slot in the game removes its local save and recovery copies. If you use cloud sync, the game queues the deletion. Reconnect to the same account and check sync status to finish. If another device changed the career, you choose which version to keep. Choosing deletion during that review preserves the rejected playable version in local Recovery. Preferences, mods and local leaderboard entries are separate from a save slot. The Data Mods reset control clears imported mods. Clearing the game's application or browser storage removes local data, including careers you may want to keep. Exported files remain wherever you saved them.

## Steam

If you play through Steam, the game can read your Steam display name and report achievements to Valve for your Steam account. Steam Rich Presence can show friends which activity you are doing, the in-game country, week and season, and the fixture you are watching. You control game activity visibility through Steam's profile privacy settings.

Steam Cloud synchronizes whole career saves between devices when available. A synchronized save includes the names and notes you entered. The game stores a digest derived from your Steam account identifier on this device to associate pending changes with the correct account.

Steam stores separate files for save revisions. Its preview index contains slot names, scout names, career dates, save times and reputation. When you delete a slot, the game writes a small deletion record so other devices can remove it from their save lists. Steam can still hold the previous career file, a competing version from another device or a save from an older build. The game normally discards older revisions as you make further changes to that slot. Files retained after deletion can remain on Steam while the slot is unused. You can manage synchronization in Steam's settings for this game. Disabling sync leaves existing remote copies in place. Valve operates Steam and explains its handling of account, platform and payment information in the [Steam Privacy Policy Agreement](https://store.steampowered.com/privacy_agreement/).

## Mobile apps (iOS and Android)

TalentScout on iOS and Android is a paid offline game without advertising SDKs or cross-app tracking. Your career saves and settings are stored locally inside the app's private storage so they survive browser cache clears.

On iOS, if you sign in to Apple Game Center, TalentScout reports unlocked achievements to Apple and can mirror encrypted career snapshots into your personal iCloud storage or iOS device backup according to your Apple ID settings. Apple operates Game Center and iCloud under the [Apple Privacy Policy](https://www.apple.com/legal/privacy/).

On Android, TalentScout supports Google Android Auto Backup and device-to-device transfer for your local career saves and preferences according to your Android system backup settings, and can integrate with Google Play Games achievements. Google operates Android Backup and Google Play under the [Google Privacy Policy](https://policies.google.com/privacy).

## Error reports

Builds configured with Sentry automatically send technical reports when the game interface encounters an error. We use them to diagnose crashes and fix faults. The report contains an event identifier, time, error type, game build, runtime environment and, where available, the location of the error in the game's compiled code.

Desktop builds keep local crash dumps and a rotating diagnostic log on your device. The log records the time, process category and, when available, a standard exit reason and numeric exit code. Automatic upload of native crash dumps is disabled. Renderer reports can include the current game screen, season, week, specialization, simulation route and a recognized technical error code.

The game filters out raw error messages, local file paths, save contents, account identifiers and attachments. Session replay and performance tracing are disabled. Like any online service receiving a connection, Sentry can receive the connection's IP address and may identify the browser or operating system handling the request. The Sentry project's retention setting determines when reports expire. Contact us for the retention period that applies to your build.

## Optional feedback and account features

The feedback form can open an editable email draft with your description, category, title and basic career context. You choose whether to send it through your email provider. If your build offers online submission and you select it, Supabase receives your feedback and any reply address you enter. During an active career it also receives the game week, season, difficulty, scout specialization and level, game version and browser or runtime identifier. We use feedback to respond and investigate the reported issue. Please leave personal details out of reports unless we need them to help.

Separate Supabase account and cloud-save features are disabled in Youth Early Access. In builds that offer them, signing in uses your email and authentication details or the Google or GitHub identity you select. Enabling account cloud saves then associates a copy of your career and slot details with your account. When a different account uses the same device, a pending upload can retain a compressed copy of the career after the other account deletes the slot. That copy is queued for the account that requested it. Turning off account cloud saves stops future synchronization. Contact us to request deletion of an account or its remaining cloud data. Steam Cloud has its own settings.

## Why we process information and for how long

Where European or UK data protection law applies, we process information needed to deliver the game and the save features you request to perform our contract with you. Our legitimate interests are diagnosing faults, maintaining a reliable game and answering support requests. If we ask for consent for a particular use, you can withdraw it by contacting us. Withdrawal applies to future processing.

Local saves last until you replace or delete them or clear the game's storage. Steam Cloud retention follows the revision and deletion process described above. We retain support correspondence and submitted feedback for as long as needed to answer the request, investigate the issue and handle follow-up, or longer if a legal obligation requires it.

## Your privacy rights

Depending on where you live, you may request access to your personal information, correction, deletion, restriction or a portable copy. You may also object to processing based on our legitimate interests. Email us with the service you used and enough detail to locate your request. We may ask for information to verify your identity. We cannot look up a career stored only on your device.

Service providers can process information in countries other than the one where you live. You may contact us for information about the safeguards applicable to a transfer or for a copy of them. You can also complain to your local data protection authority. For data held by Valve as Steam's operator, see [Steam's privacy rights guidance](https://store.steampowered.com/privacy_agreement/).
