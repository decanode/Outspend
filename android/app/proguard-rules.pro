# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Add any project specific keep options here:

# The app's own native modules (SMS, notification capture, widget, backup crypto) are found by React Native by name.
-keep class com.decanode.outspend.** { *; }

# WatermelonDB (the database) calls its native code through JNI and reflection.
-keep class com.nozbe.watermelondb.** { *; }

# In-app billing (react-native-iap and the Nitro modules it uses).
-keep class com.margelo.nitro.** { *; }
-keep class com.dooboolab.** { *; }
-keep class com.android.vending.billing.** { *; }

# react-native-fs and the WebView that shows the voyage scene.
-keep class com.rnfs.** { *; }
-keep class com.reactnativecommunity.webview.** { *; }

# Hermes and the JNI bridge.
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.jni.** { *; }
