import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import Header from './components/Header';
import Footer from './components/Footer';
import Home from './pages/Home';
import About from './pages/About';
import DynamicPage from './pages/DynamicPage';
import Programs from './pages/Programs';
import ProgramDetail from './pages/ProgramDetail';
import ScrollToTop from './components/ScrollToTop';
import Modals from './components/Modals';
import { useI18n } from './lib/i18n';

/*
 * ⚡ Bolt Optimization:
 * Extracted `ArticleModal` and `LetterModal` states
 * into a separate `<Modals />` component. This prevents full-page re-renders
 * of `App` (and all its children) whenever a modal is opened or closed.
 */
const App: React.FC = () => {
    const { lang, loading } = useI18n();

    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen bg-white">
                <div className="w-10 h-10 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin"></div>
            </div>
        );
    }

    return (
        <HelmetProvider>
            <Router>
                <ScrollToTop />
                <div className={`app-container ${lang}`}>
                    <Header />
                    <Routes>
                        {/* Standard Routes (Korean) */}
                        <Route path="/" element={<Home />} />
                        <Route path="/about" element={<About />} />
                        <Route path="/listen" element={<Navigate to="/programs" replace />} />
                        <Route path="/programs" element={<Programs />} />
                        <Route path="/programs/:slug" element={<ProgramDetail />} />
                        <Route path="/p/:slug" element={<DynamicPage />} />

                        {/* English Routes (Prefix matching) */}
                        <Route path="/en" element={<Home />} />
                        <Route path="/en/about" element={<About />} />
                        <Route path="/en/listen" element={<Navigate to="/en/programs" replace />} />
                        <Route path="/en/programs" element={<Programs />} />
                        <Route path="/en/programs/:slug" element={<ProgramDetail />} />
                        <Route path="/en/p/:slug" element={<DynamicPage />} />
                        
                        {/* Fallback English Catch-all */}
                        <Route path="/en/*" element={<Home />} />

                        <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                    <Footer />
                </div>

                <Modals />
            </Router>
        </HelmetProvider>
    );
};

export default App;
