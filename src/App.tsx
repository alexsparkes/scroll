import { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Nav } from "./components/Nav";
import { useReader } from "./state/reader";
import { FeedProvider } from "./state/feed";
import { ProfileProvider, useProfile } from "./state/profile";
import { SavedProvider } from "./state/saved";
import { ThemeProvider } from "./state/theme";
import { ToastProvider } from "./state/toast";
import Feed from "./pages/Feed";

const Reader = lazy(() => import("./components/Reader"));
const Welcome = lazy(() => import("./pages/Welcome"));
const PageView = lazy(() => import("./pages/PageView"));
const TopicView = lazy(() => import("./pages/TopicView"));
const Surprise = lazy(() => import("./pages/Surprise"));
const World = lazy(() => import("./pages/World"));
const Daily = lazy(() => import("./pages/Daily"));
const Mix = lazy(() => import("./pages/Mix"));
const Trail = lazy(() => import("./pages/Trail"));

const Discover = lazy(() => import("./pages/Discover"));
const Search = lazy(() => import("./pages/Search"));
const Saved = lazy(() => import("./pages/Saved"));
const More = lazy(() => import("./pages/More"));
const NotFound = lazy(() => import("./pages/NotFound"));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Shell() {
  const { t } = useTranslation();
  const { current } = useReader();
  const { pathname } = useLocation();
  const { decided } = useProfile();

  // Never block shared deep links (?read=, /page, /saved, /daily, /trail, /topic, /mix) behind onboarding.
  if (!decided && pathname === "/" && !current) {
    return (
      <Suspense fallback={null}>
        <Welcome />
      </Suspense>
    );
  }

  return (
    <>
      {/* Everything behind the reader sheet is inert while it is open. */}
      <div inert={!!current}>
        <a href="#main" className="skip-link">
          {t("a11y.skip")}
        </a>
        <Nav />
        <main id="main" className="shell-main" tabIndex={-1}>
          <ErrorBoundary key={pathname}>
            <Suspense fallback={null}>
              <Routes>
                <Route path="/" element={<Feed />} />
                <Route path="/discover" element={<Discover />} />
                <Route path="/search" element={<Search />} />
                <Route path="/saved" element={<Saved />} />
                <Route path="/more" element={<More />} />
                <Route path="/mix" element={<Mix />} />
                <Route path="/page" element={<PageView />} />
                <Route path="/daily" element={<Daily />} />
                <Route path="/topic" element={<TopicView />} />
                <Route path="/surprise" element={<Surprise />} />
                <Route path="/world" element={<World />} />
                <Route path="/trail" element={<Trail />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      {current && (
        <Suspense fallback={null}>
          <Reader />
        </Suspense>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <SavedProvider>
            <ProfileProvider>
              <BrowserRouter>
                <FeedProvider>
                  <ScrollToTop />
                  <Shell />
                </FeedProvider>
              </BrowserRouter>
            </ProfileProvider>
          </SavedProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
