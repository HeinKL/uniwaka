// Settings that come from environment variables, added on top of app.json.
//
// GOOGLE_MAPS_ANDROID_API_KEY: Android builds (APK / Play Store) need their own Google Maps key,
// because react-native-maps runs on Google's map engine on Android, even though the app shows
// OpenStreetMap tiles. Expo Go has its own key, so local development works without it.
// Set it in the EAS environment the build uses (see eas.json), never in this repo:
//   npx eas-cli@latest env:set --name GOOGLE_MAPS_ANDROID_API_KEY --value <key> \
//     --environment preview --visibility sensitive
module.exports = ({ config }) => {
  const mapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ...(mapsKey ? [['react-native-maps', { androidGoogleMapsApiKey: mapsKey }]] : []),
    ],
  };
};
