# 重新打包 APK

APK 的构建工程在 **`D:\shiyi-build\capacitor\`**（本机英文路径，避免中文路径导致 Gradle 构建失败），工具链在 `D:\shiyi-build\toolchain\`。

## 什么时候需要重新打包

改了 `手机版/` 里的网页代码（`index.html` / `css/` / `js/` / 图标）之后，需要重新生成 APK。

## 应用图标说明

APK 的桌面图标用的是桌面版那张遗忘曲线图标 `D:\艾宾浩斯背诵工具\assets\app_icon.png`（1024×1024）。它已生成到 Android 工程的 `app/src/main/res/mipmap-*/`：

- `ic_launcher.png` / `ic_launcher_round.png`：整张图标缩放，供传统桌面图标使用；
- `ic_launcher_foreground.png`：只提取白色遗忘曲线（透明底），作为自适应图标前景；
- `values/ic_launcher_background.xml` 的背景色设为图标主紫 `#6459EC`。

如果以后要换图标，从新的 `app_icon.png` 重新生成这套资源即可。

## 提醒功能依赖

每日提醒用 `@capacitor/local-notifications@7.0.7` 插件（与 Capacitor 7 匹配），已装在 `D:\shiyi-build\capacitor\node_modules` 并通过 `cap sync` 接入 Android 工程。`app/src/main/AndroidManifest.xml` 里额外声明了三个权限：

- `POST_NOTIFICATIONS`：Android 13+ 发通知必需；
- `RECEIVE_BOOT_COMPLETED` / `SCHEDULE_EXACT_ALARM`：保证应用被回收后每天重复的提醒仍能触发。

前端逻辑在 `js/reminder.js`，设置单独保存在 localStorage key `shiyi_mobile_reminder`，不进背诵数据文件。如果重装 node_modules，记得重新 `npm install @capacitor/local-notifications@7.0.7`。

## 重新打包步骤

1. 把 `手机版/` 下的 `index.html`、`css/`、`js/`、`icons/`、`manifest.webmanifest`、`sw.js` 复制到
   `D:\shiyi-build\capacitor\www\`（覆盖原文件）。

2. 在 `D:\shiyi-build\capacitor\` 下同步网页资源：

   ```bash
   npx cap sync android
   ```

3. 编译正式包（用 JDK 21，Capacitor 7 要求 Java 21）：

   ```bash
   cd D:\shiyi-build\capacitor\android
   set JAVA_HOME=D:\shiyi-build\toolchain\jdk21\jdk-21.0.13.1+2
   gradlew.bat assembleRelease --no-daemon
   ```

4. 产物在 `android\app\build\outputs\apk\release\app-release.apk`，复制到 `手机版\` 并改成想要的文件名。

## 工具链清单（本机已装）

| 组件 | 路径 |
| --- | --- |
| JDK 21 | `D:\shiyi-build\toolchain\jdk21\jdk-21.0.13.1+2` |
| Android SDK | `D:\shiyi-build\toolchain\android-sdk` |
| SDK 平台 | platforms;android-35、build-tools;35.0.0、platform-tools |
| 签名密钥 | `D:\shiyi-build\capacitor\shiyi-release.keystore`（别名 shiyi） |
| Gradle | 由 `gradlew.bat` 自动管理，已下载到用户目录 |

> 注意：签名密钥 `shiyi-release.keystore` 必须妥善保管。**丢失后无法用同一签名更新已安装的应用**——用户需要先卸载旧版才能装新版。密钥密码记录在 `android\key.properties`。
