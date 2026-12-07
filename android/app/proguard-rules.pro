# DharRide Android Release ProGuard / R8 Rules

# Keep MainActivity & MethodChannel entry points
-keep class com.example.dharride.dharride.MainActivity { *; }

# Keep Flutter Local Notifications & Gson serialization models
-keep class com.dexterous.** { *; }
-keepclassmembers class * {
    @com.google.gson.annotations.SerializedName <fields>;
}

# Keep JNA & Dart JNI / H3 bindings used by h3_flutter
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-keep class io.github.dart_lang.dart_jni.** { *; }
-keep class com.github.dart_lang.** { *; }
-dontwarn java.awt.**
-dontwarn javax.swing.**

# Keep AndroidX Window & Flutter embedding classes
-keep class androidx.window.** { *; }

