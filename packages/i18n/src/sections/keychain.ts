export const keychainZh = {
  "keychain.error.title.darwin": "尚未恢复已保存的连接",
  "keychain.error.body.darwin":
    "请在「设置 → 通用 → 允许 Botler 使用系统钥匙串」中点「恢复连接」。macOS 可能要求本人确认。凭据仍然加密保存。",
  "keychain.error.short.darwin": "请在「设置 → 通用」中恢复钥匙串连接。",
  "keychain.error.title.win32": "系统凭据存储暂不可用",
  "keychain.error.body.win32":
    "Botler 暂时无法访问 Windows 系统凭据加密服务，无法读取或保存已加密的凭据。请点击「重试」；如果仍失败，请确认当前 Windows 账户已解锁，或完全退出 Botler 后重新打开。",
  "keychain.error.short.win32":
    "Windows 系统凭据存储暂不可用。请点击重试；若仍失败，请完全退出 Botler 后重新打开。",
  "keychain.error.title.linux": "系统密钥环暂不可用",
  "keychain.error.body.linux":
    "Botler 暂时无法访问系统密钥环（如 GNOME Keyring 或 KWallet），无法读取或保存已加密的凭据。如果系统正在请你给新密钥环设密码或解锁，请先完成系统弹窗，然后点击「重试」。",
  "keychain.error.short.linux":
    "系统密钥环暂不可用。若系统正在请你设密码或解锁密钥环，完成后点重试即可。",
  "keychain.error.title.other": "系统安全凭据存储暂不可用",
  "keychain.error.body.other":
    "Botler 暂时无法访问系统安全凭据存储（更新应用或锁屏后可能需要重新授权）。请点击「重试」，若系统弹出授权窗口请选择允许；若仍失败，请完全退出 Botler 后重新打开。",
  "keychain.error.short.other":
    "系统安全凭据存储暂不可用。请点击重试并允许系统授权提示，或完全退出 Botler 后重新打开。",
  "keychain.error.timeout.title.darwin": "等待系统钥匙串响应",
  "keychain.error.timeout.body.darwin":
    "系统可能正在弹出钥匙串授权窗口，请确认后选择「始终允许」，然后点击「重试」。",
  "keychain.error.timeout.short.darwin": "系统可能正在弹出钥匙串授权窗口，允许后点重试即可。",
  "keychain.error.timeout.title.win32": "等待系统凭据存储响应",
  "keychain.error.timeout.body.win32":
    "系统可能正在等待你确认凭据访问或解锁当前账户，完成后点击「重试」。",
  "keychain.error.timeout.short.win32": "系统凭据存储响应较慢，请确认系统提示后点重试。",
  "keychain.error.timeout.title.linux": "等待系统密钥环响应",
  "keychain.error.timeout.body.linux":
    "系统可能正在请你给密钥环设密码或解锁（请留意桌面弹出的系统窗口）。设好后点击「重试」即可，无需重启 Botler。",
  "keychain.error.timeout.short.linux": "系统可能正在请你给密钥环设密码或解锁，设好后点重试即可。",
  "keychain.error.timeout.title.other": "等待系统凭据存储响应",
  "keychain.error.timeout.body.other":
    "系统可能正在请你为密钥环设密码或确认授权，完成后点击「重试」。",
  "keychain.error.timeout.short.other": "系统可能正在请你确认密钥环弹窗，完成后点重试即可。",
} as const;

export const keychainEn = {
  "keychain.error.title.darwin": "Saved connections are paused",
  "keychain.error.body.darwin":
    "Go to Settings → General → Allow Botler to use Keychain and choose Restore connections. macOS may ask for confirmation. Your saved credentials remain encrypted.",
  "keychain.error.short.darwin": "Restore Keychain access in Settings → General.",
  "keychain.error.title.win32": "Windows credential storage is unavailable",
  "keychain.error.body.win32":
    "Botler cannot access Windows protected credential storage right now, so encrypted credentials cannot be read or saved. Click Retry. If it still fails, make sure your Windows session is unlocked, or quit Botler completely and reopen it.",
  "keychain.error.short.win32":
    "Windows credential storage is unavailable. Click Retry; if it still fails, quit Botler completely and reopen it.",
  "keychain.error.title.linux": "System keyring is unavailable",
  "keychain.error.body.linux":
    "Botler cannot access the system keyring (such as GNOME Keyring or KWallet) right now, so encrypted credentials cannot be read or saved. If your system is asking you to set a password for a new keyring or unlock it, finish that prompt and click Retry.",
  "keychain.error.short.linux":
    "System keyring is unavailable. Finish any system prompt to set a keyring password or unlock it, then click Retry.",
  "keychain.error.title.other": "Protected credential storage is unavailable",
  "keychain.error.body.other":
    "Botler cannot access the system’s protected credential storage right now (re-approval may be needed after an app update or screen lock). Click Retry and approve any system prompt that appears; if it still fails, quit Botler completely and reopen it.",
  "keychain.error.short.other":
    "Protected credential storage is unavailable. Click Retry and approve any system prompt, or quit Botler completely and reopen it.",
  "keychain.error.timeout.title.darwin": "Waiting for System Keychain",
  "keychain.error.timeout.body.darwin":
    "macOS may be showing a Keychain approval prompt. Choose “Always Allow” there, then click Retry.",
  "keychain.error.timeout.short.darwin":
    "macOS may be showing a Keychain prompt. Approve it, then click Retry.",
  "keychain.error.timeout.title.win32": "Waiting for Windows credential storage",
  "keychain.error.timeout.body.win32":
    "Windows may be waiting for a credential confirmation or an unlocked session. Finish that, then click Retry.",
  "keychain.error.timeout.short.win32":
    "Windows credential storage is taking a moment. Finish any prompt, then click Retry.",
  "keychain.error.timeout.title.linux": "Waiting for the system keyring",
  "keychain.error.timeout.body.linux":
    "Your system may be asking you to set a password for a new keyring or unlock it (check for a system prompt). Once done, click Retry—no need to restart Botler.",
  "keychain.error.timeout.short.linux":
    "Your system may be asking you to set a keyring password or unlock it. Once done, click Retry.",
  "keychain.error.timeout.title.other": "Waiting for protected credential storage",
  "keychain.error.timeout.body.other":
    "Your system may be asking you to set a keyring password or approve access. Finish that prompt, then click Retry.",
  "keychain.error.timeout.short.other":
    "Your system may be showing a keyring prompt. Finish it, then click Retry.",
} as const;
