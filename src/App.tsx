import { Navigate, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { HostPage } from './pages/HostPage';
import { RemotePage } from './pages/RemotePage';
import { TvPage } from './pages/TvPage';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/tv" element={<TvPage />} />
      <Route path="/remote" element={<RemotePage />} />
      <Route path="/host" element={<HostPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
