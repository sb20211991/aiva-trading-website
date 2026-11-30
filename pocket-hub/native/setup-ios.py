#!/usr/bin/env python3
"""Adds what iPhone background navigation needs to the generated iOS project: background location mode and the
location permission texts Apple requires. Run after `npx cap add ios`."""
import plistlib
p = 'ios/App/App/Info.plist'
with open(p, 'rb') as f:
    d = plistlib.load(f)
modes = set(d.get('UIBackgroundModes', [])) | {'location', 'audio'}
d['UIBackgroundModes'] = sorted(modes)
d['NSLocationWhenInUseUsageDescription'] = 'Aiva Maps uses your location to show where you are and to guide you, also without internet.'
d['NSLocationAlwaysAndWhenInUseUsageDescription'] = 'Aiva Maps keeps guiding you with the screen locked or another app open while navigation is on.'
d['NSLocationAlwaysUsageDescription'] = d['NSLocationAlwaysAndWhenInUseUsageDescription']
with open(p, 'wb') as f:
    plistlib.dump(d, f)
print('Info.plist: background location and permission texts added')
