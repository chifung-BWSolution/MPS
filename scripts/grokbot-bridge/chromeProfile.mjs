/**
 * 從 Chrome Local State 找出顯示名稱為 Login 的設定檔目錄。
 * 目錄名不一定叫 Login；這台機器的 Login 帳號在 Profile 2。
 */

export function selectChromeProfile(localState, wantedName = 'Login') {
  const cache = localState?.profile?.info_cache;
  if (!cache || typeof cache !== 'object') {
    throw new Error('Chrome Local State 沒有 profile.info_cache，無法確認 Login 設定檔。');
  }
  const wanted = String(wantedName || 'Login').trim().toLowerCase();
  const matches = [];
  for (const [directory, info] of Object.entries(cache)) {
    const name = String(info?.name || '').trim();
    const gaia = String(info?.gaia_name || '').trim();
    if (
      directory.toLowerCase() === wanted ||
      name.toLowerCase() === wanted ||
      gaia.toLowerCase() === wanted
    ) {
      matches.push({
        directory,
        name: name || directory,
        userName: String(info?.user_name || ''),
      });
    }
  }
  if (matches.length === 0) {
    const known = Object.entries(cache)
      .map(([directory, info]) => `${directory}=${String(info?.name || '')}`)
      .join(', ');
    throw new Error(`找不到名稱為 ${wantedName} 的 Chrome 設定檔。現有：${known}`);
  }
  if (matches.length > 1) {
    throw new Error(
      `名稱 ${wantedName} 對到多個設定檔：${matches.map((item) => item.directory).join(', ')}`,
    );
  }
  return matches[0];
}

/**
 * 實測：Chrome 已在跑時，再帶 --remote-debugging-port 的行程會立刻結束，9222 不會開，
 * Login 的 Cookies 也被鎖住，不能複製去另一個 user-data-dir。
 */
export function decideChromeAttach({ portOpen, chromeRunning, profile }) {
  const who = profile?.userName
    ? `${profile.name}（目錄 ${profile.directory}，${profile.userName}）`
    : `${profile?.name || 'Login'}（目錄 ${profile?.directory || '未知'}）`;
  if (portOpen) return { action: 'use_existing', reason: '' };
  if (chromeRunning) {
    return {
      action: 'fail',
      reason:
        `偵錯埠沒有打開，而且 Chrome 已在執行。GrokBot 必須用設定檔 ${who} 的同一個登入工作階段，` +
        '不能改開一個沒有 Cookies 的新設定檔。請先關閉全部 Chrome，再執行 npm run grokbot:bridge。',
    };
  }
  return { action: 'launch', reason: '' };
}
