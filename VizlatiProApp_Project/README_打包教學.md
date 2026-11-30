# ⚡ CARDSVIZLATI PRO 原生封裝 App v6.0（雲端一鍵產出 APK 指南）

本專案已直接內建 4 大輕量防封鎖模組（`app/src/main/assets/`）與專屬永久簽章金鑰（`app/keystore/vizlati_release.p12`），日後更新程式碼重新打包可直接覆蓋安裝，**不會遺失登入狀態或實價庫資料**。

## 🚀 3 分鐘雲端打包 `.apk` 步驟（免安裝開發軟體）

1. 在電腦打開 [GitHub](https://github.com/) 並登入，點右上角 **`+` ➔ `New repository`**：
   - **Repository name**：隨意填寫（例如 `vizlati-pro-app`）
   - 勾選 **`Private`（私人儲存庫，保護你的自用工具不公開）**
   - 點擊最下方 **`Create repository`**。
2. 在新建好的空白儲存庫頁面中，點擊藍色連結 **`uploading an existing file`**：
   - 將本壓縮包解壓縮後，**打開資料夾並全選裡面的所有檔案與子資料夾**（包含 `.github`、`app`、`build.gradle.kts`、`settings.gradle.kts`、`gradle.properties`），直接拖曳進網頁上傳框。
   - 等進度條跑完後，點擊下方綠色 **`Commit changes`**。
3. 點擊儲存庫頂端導覽列的 **`Actions`** 分頁：
   - 你會看到 **`Build Vizlati PRO APK`** 正在自動編譯（黃色轉圈圈，約需 **2～3 分鐘**）。
   - 等變成 **綠色勾勾 ✅** 後，點進該筆紀錄，滑到最下方 **`Artifacts`** 區塊，點擊 **`Vizlati-PRO-APK`** 下載壓縮包，解開裡面就是 **`CARDSVIZLATI_PRO_v6.0.apk`**！

> 💡 **防漏傳保險**：若拖曳上傳時電腦漏掉了 `.github` 資料夾導致 `Actions` 分頁沒自動跑，只要在 `Actions` 分頁點擊 **`set up a workflow yourself`**，把專案內 `github_workflow_backup.txt` 的內容複製貼上去，點右上角 **`Commit changes`**，就會立刻開始自動編譯！

## 📱 手機安裝與舊資料無痛搬家

1. 將 `CARDSVIZLATI_PRO_v6.0.apk` 傳到手機點擊安裝（若跳出 Play 安全防護詢問未上架應用，點「更多詳細資訊 ➔ 仍要安裝」）。
2. 首次開啟 App 請點選 **「允許通知」**，並至手機「設定 ➔ 應用程式 ➔ Vizlati PRO ➔ 電池」選取 **「不受限制」**（確保切去滑 LINE 或鎖螢幕時背景壓秒 100% 準時）。
3. 輸入**電子郵件與密碼**登入網站（App 會自動永久保存登入 Cookie，重開免再登入）。
4. 點開頂部戰情室 ➔ **`⚙️ 設定` ➔ `📦 全站資料搬家備份 / 還原`**，選擇先前從 Firefox 匯出的 `.json` 檔案（或貼上備份文字）點擊還原，自動重整後即完成 100% 搬家！
