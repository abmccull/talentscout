import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "game.talentscout.app",
  appName: "TalentScout",
  webDir: "out-mobile",
  backgroundColor: "#101411",
  server: {
    androidScheme: "https",
    iosScheme: "capacitor",
    hostname: "localhost",
  },
  ios: {
    contentInset: "never",
    allowsLinkPreview: false,
    scrollEnabled: true,
    backgroundColor: "#101411",
    preferredContentMode: "recommended",
  },
  android: {
    backgroundColor: "#101411",
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: "#101411",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
    Keyboard: {
      resize: "body",
      resizeOnFullScreen: true,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0b0e12",
      overlaysWebView: true,
    },
    SystemBars: {
      insetsHandling: "css",
    },
  },
};

export default config;
