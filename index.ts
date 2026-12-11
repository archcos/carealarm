import 'expo-router/entry';
// Android and iOS also start the app without a screen (call push, background sync). expo-router loads the routes only
// when a screen shows, so background tasks must be defined from here or a closed app never rings.
import './src/lib/calls';
import './src/lib/sync';
