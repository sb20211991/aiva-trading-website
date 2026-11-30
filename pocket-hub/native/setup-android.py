#!/usr/bin/env python3
"""Adds what background navigation needs to the generated Android project: location and foreground-service
permissions (Android 14 needs FOREGROUND_SERVICE_LOCATION), notification permission (Android 13+) for the
"navigating" notification, and the plugin's location foreground service. Run after `npx cap add android`."""
import re, sys
p = 'android/app/src/main/AndroidManifest.xml'
s = open(p).read()
perms = ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION', 'POST_NOTIFICATIONS', 'WAKE_LOCK']
add = ''.join(f'    <uses-permission android:name="android.permission.{x}" />\n' for x in perms if f'permission.{x}"' not in s)
s = s.replace('</manifest>', add + '    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n</manifest>')
svc = '<service android:name="com.equimaps.capacitor_background_geolocation.BackgroundGeolocationService" android:enabled="true" android:exported="true" android:foregroundServiceType="location" />'
if 'BackgroundGeolocationService' not in s:
    s = s.replace('</application>', f'        {svc}\n    </application>')
open(p, 'w').write(s)
print('AndroidManifest.xml: background navigation permissions and service added')
