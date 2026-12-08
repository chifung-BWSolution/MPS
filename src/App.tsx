import { Suspense, ReactNode } from "react";
import { Routes, Route } from "react-router-dom";
import Home from "./components/home";
import { Toaster } from "./components/ui/sonner";
import { useAuth, AuthProvider } from "./context/AuthContext";
import { LoginPage } from "./components/auth/LoginPage";
import { Loader2 } from "lucide-react";
import { TalentInvitePublicPage } from "./components/talent/TalentInvitePublicPage";
import { TalentSubmissionViewPage } from "./components/talent/TalentSubmissionViewPage";
import { VolunteerApplyPublicPage } from "./components/marketing/VolunteerApplyPublicPage";
import { FramerOAuthCallbackPage } from "./components/tools-center/readdy-framer/FramerOAuthCallbackPage";
import { SocialOAuthCallbackPage } from "./components/tools-center/content/social/accounts/SocialOAuthCallbackPage";
import { SocialDeliveryPage } from "./components/tools-center/content/social/accounts/SocialDeliveryPage";
import { AltPilotDemoPage } from "./components/tools-center/alt-pilot/AltPilotDemoPage";
import { InquiryPublicPage } from "./components/website/InquiryPublicPage";
import { VersionUpdateBar } from "./components/layout/VersionUpdateBar";
import { isInquiryPublicHost } from "./lib/siteUrl";

const SHOW_ALT_PILOT_DEMO = import.meta.env.VITE_ALT_PILOT_DEMO === "1";

function AuthGuard({ children }: { children: ReactNode }) {
  const { isAuthenticated, isAuthorized, loading, authError } = useAuth();

  // Show fullscreen loading spinner during auth state transition
  // This prevents the AuthGuard from bouncing the user to login prematurely
  if (loading) {
    return (
      <div className="min-h-screen bg-[#f5f8fc] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="relative">
            <div className="w-16 h-16 border-4 border-teal-100 rounded-full" />
            <Loader2 size={40} className="text-teal-600 animate-spin absolute inset-0 m-auto" />
          </div>
          <div className="text-center">
            <p className="text-[14px] font-medium text-[#0d1a2d]">正在驗證身份...</p>
            <p className="text-[12px] text-muted-foreground mt-1">請稍候，系統正在確認您的帳戶權限</p>
          </div>
        </div>
      </div>
    );
  }

  // Not authenticated or not authorized — show login page
  if (!isAuthenticated || !isAuthorized) {
    return <LoginPage authError={authError} />;
  }

  return <>{children}</>;
}

function isPublicInquiryPath(): boolean {
  const base = String(import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const path = window.location.pathname;
  const rest = base && path.startsWith(base) ? path.slice(base.length) || '/' : path;
  return rest.startsWith('/inquiry/');
}

function PublicFormHostNotice() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#f5f8fc] px-6">
      <p className="max-w-md text-center text-[16px] leading-7 text-slate-800">這是表格網域。請使用發給你的表格連結。</p>
    </div>
  );
}

function App() {
  if (typeof window !== 'undefined' && isInquiryPublicHost(window.location.hostname) && !isPublicInquiryPath()) {
    return <PublicFormHostNotice />;
  }

  return (
    <AuthProvider>
      <VersionUpdateBar />
      <Suspense fallback={<p>Loading...</p>}>
        <>
          <Routes>
            {/* Public talent self-fill form — no auth required */}
            <Route path="/talent/invite/:token" element={<TalentInvitePublicPage />} />
            {/* Public volunteer recruitment form — shared campaign link, no auth */}
            <Route path="/volunteer/apply/:slug" element={<VolunteerApplyPublicPage />} />
            {/* Public inquiry form built in 表格設定 — no auth */}
            <Route path="/inquiry/:linkId" element={<InquiryPublicPage />} />
            {/* Framer MCP OAuth popup callback — renders in app origin so Supabase text/plain override is bypassed */}
            <Route path="/framer-oauth-callback" element={<FramerOAuthCallbackPage />} />
            {/* 社群平台 OAuth popup callback：需要登入 session 才能把 token 加密落庫 */}
            <Route
              path="/social-oauth-callback"
              element={
                <AuthGuard>
                  <SocialOAuthCallbackPage />
                </AuthGuard>
              }
            />
            {/* Local-only ALT Pilot preview; only present when VITE_ALT_PILOT_DEMO=1 at build time */}
            {SHOW_ALT_PILOT_DEMO ? (
              <Route
                path="/alt-pilot-demo"
                element={
                  <div className="min-h-screen bg-[#f5f8fc] p-6">
                    <AltPilotDemoPage
                      onExit={() => {
                        window.location.href = "/";
                      }}
                    />
                  </div>
                }
              />
            ) : null}
            {/* Auth-required read-only view of a submitted form */}
            <Route
              path="/talent/submissions/:id"
              element={
                <AuthGuard>
                  <TalentSubmissionViewPage />
                </AuthGuard>
              }
            />
            {/* 社媒半自動交付頁（手機用）：複製文案 → 開平台 → 回來標記已發 */}
            <Route
              path="/social-delivery/:postId"
              element={
                <AuthGuard>
                  <SocialDeliveryPage />
                </AuthGuard>
              }
            />
            {/* Everything else requires authentication */}
            <Route
              path="/*"
              element={
                <AuthGuard>
                  <Home />
                </AuthGuard>
              }
            />
          </Routes>
          <Toaster />
        </>
      </Suspense>
    </AuthProvider>
  );
}

export default App;
