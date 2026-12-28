// Browser preview only (.claude/launch.json): phone-only parts are stand-ins and all data is made up. Never used by a real build.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const PHONE_ONLY = ['react-native-callkeep', 'react-native-voip-push-notification', '@livekit/react-native', '@livekit/react-native-webrtc', 'react-native-alarm-scheduler', 'expo-notifications', 'expo-background-task', 'expo-task-manager'];
const config = getDefaultConfig(path.resolve(__dirname, '../..'));
config.resolver.resolveRequest = (context, name, platform) => {
  const file = (f) => ({ type: 'sourceFile', filePath: path.join(__dirname, f) });
  if (PHONE_ONLY.includes(name)) return file('phone-only.js');
  if (name === '@/lib/supabase' || (name === './supabase' && context.originModulePath.includes('lib'))) return file('demo-data.js');
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
