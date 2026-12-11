# TalentScout Mobile Release Guide (iOS & Android)

- **Branch:** `mobile`
- **App ID / Package Name:** `game.talentscout.app`
- **Monetization:** Paid upfront (no IAP SDK, no ad/tracking SDK)
- **Form Factor:** Universal — portrait-locked on phones, full portrait + landscape on iPads and Android tablets
- **Cloud Saves:** Native platform storage only (local atomic filesystem mirror + iOS iCloud / Android Auto Backup)

## Local Commands

```bash
# 1. Regenerate all branded iOS/Android icons & dark splash screens from public/images/branding/icon-whistle-badge.png
npm run mobile:assets

# 2. Build static production export, strip Steam-only art, optimize PNGs in-place, seal mobile CSP, verify < 95 MiB budget
npm run build:mobile

# 3. Sync Capacitor native shells
npm run mobile:sync

# 4. Build Android Debug APK or Play Store AAB
npm run mobile:android:debug
npm run mobile:android:bundle
```

## Signing & Store Submission Checklist

### Apple App Store (iOS + iPadOS Universal)
1. Open `ios/App/App.xcodeproj` in Xcode 16+ on macOS after running `npm run build:mobile && npm run mobile:sync:ios`.
2. In **Signing & Capabilities** for target `App`:
   - Select your Apple Developer Team and verify Bundle Identifier `game.talentscout.app`.
   - Add **Game Center** capability (wired to `TalentScoutNativePlugin.swift`).
   - Add **iCloud** capability → enable **iCloud Documents** (`iCloud.game.talentscout.app`) for cross-device iOS save sync.
3. Verify `ios/App/App/PrivacyInfo.xcprivacy` (`NSPrivacyTracking = false`, `UserDefaults` `CA92.1`, `FileTimestamp` `C617.1`) matches your App Store Connect Privacy Nutrition Labels.
4. Archive (**Product → Archive**) and upload to **TestFlight** for physical iPhone + iPad testing before App Store submission.

### Google Play Console (Android Phone + Tablet)
1. Generate a release upload keystore (store securely outside Git):
   ```bash
   keytool -genkey -v -keystore talentscout-upload.jks -alias talentscout -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Build `android/app/build/outputs/bundle/release/app-release.aab` via `npm run mobile:android:bundle` and sign with your upload keystore (or configure Gradle signing via environment secrets in CI).
3. Upload to **Google Play Internal Testing** → run **Closed Testing** (if required for personal accounts: ≥12 testers for 14 continuous days) → promote to Production.
4. Target API is `36` (`minSdk 24`) with edge-to-edge insets, Auto Backup rules (`backup_rules.xml` & `data_extraction_rules.xml`), and paid-upfront Play Console pricing.
