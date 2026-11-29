/**
 * @format
 */

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { RoosterIslandRoot } from './src/island/RoosterIsland';

AppRegistry.registerComponent(appName, () => App);
// The floating "dynamic island" shown over other apps when the user says "Hey ROOSTER".
AppRegistry.registerComponent('RoosterIsland', () => RoosterIslandRoot);
