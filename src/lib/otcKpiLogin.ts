import { supabase } from './supabase';

const allowedOrigins = new Set([
  'https://www.oneteam-connect.com',
  'https://oneteam-connect.com',
  'https://otc-app-2-0.vercel.app',
]);
if (import.meta.env.VITE_OTC_APP_ORIGIN) allowedOrigins.add(new URL(import.meta.env.VITE_OTC_APP_ORIGIN).origin);

// Run before mounting AuthProvider so it only sees the verified session.
export async function acceptOtcKpiLogin(): Promise<void> {
  const url = new URL(window.location.href);
  if (url.searchParams.get('otc_kpi') !== '1') return;
  const otcOrigin = url.searchParams.get('otc_origin') || '';
  if (!allowedOrigins.has(otcOrigin)) throw new Error('untrusted_origin');
  url.searchParams.delete('otc_origin');
  url.searchParams.delete('otc_kpi');
  window.history.replaceState(window.history.state, '', url);
  const parent = window.opener;
  if (!parent) return;
  const root = document.getElementById('root');
  if (root) root.textContent = '正在登入 MPS…';
  try {
    const { tokenHash, userId } = await new Promise<{tokenHash:string;userId:string}>((resolve,reject) => {
      const timer = window.setTimeout(() => {
        window.removeEventListener('message', receive);
        reject(new Error('timeout'));
      }, 22000);
      function receive(e: MessageEvent) {
        if (e.origin !== otcOrigin || e.source !== parent || e.data?.type !== 'otc-kpi-login') return;
        if (typeof e.data.tokenHash !== 'string' || typeof e.data.userId !== 'string') return;
        window.removeEventListener('message', receive);
        clearTimeout(timer);
        resolve(e.data);
      }
      window.addEventListener('message', receive);
      parent.postMessage({type:'otc-kpi-ready'}, otcOrigin);
    });
    const {data:{session}} = await supabase.auth.getSession();
    if (session && session.user.id !== userId) throw new Error('account_conflict');
    if (!session) {
      const {data,error} = await supabase.auth.verifyOtp({type:'magiclink',token_hash:tokenHash});
      if (error || data.session?.user.id !== userId) throw new Error('login_failed');
    }
    try { localStorage.removeItem('mps_dev_bypass_session'); } catch { /* storage unavailable */ }
    parent.postMessage({type:'otc-kpi-result',ok:true}, otcOrigin);
  } catch {
    parent.postMessage({type:'otc-kpi-result',ok:false}, otcOrigin);
    throw new Error('MPS 單點登入失敗，請核對登入帳戶後重試。');
  } finally {
    window.opener = null;
  }
}
