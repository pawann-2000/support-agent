import { Navigate, Route, Routes } from "react-router";
import { LoginPage } from "@/features/auth/login-page";
import { RedirectIfAuthenticated, RequireAuth } from "@/features/auth/route-guards";
import { SignupPage } from "@/features/auth/signup-page";
import { ConversationPage } from "@/features/chat/conversation-page";
import { MessagesPage } from "@/features/chat/messages-page";
import { ArticlePage } from "@/features/help/article-page";
import { HelpPage } from "@/features/help/help-page";
import { HomePage } from "@/features/home/home-page";
import { MobileFrame } from "@/layout/mobile-frame";
import { TabLayout } from "@/layout/tab-layout";

export function App() {
  return (
    <Routes>
      <Route element={<MobileFrame />}>
        <Route element={<RedirectIfAuthenticated />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="signup" element={<SignupPage />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route element={<TabLayout />}>
            <Route index element={<HomePage />} />
            <Route path="messages" element={<MessagesPage />} />
            <Route path="help" element={<HelpPage />} />
          </Route>
          <Route path="messages/:conversationId" element={<ConversationPage />} />
          <Route path="help/:articleId" element={<ArticlePage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
