# Правила ProGuard для релизной сборки (сейчас минификация выключена)
-keep class com.studio.site.MainActivity$Bridge { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
