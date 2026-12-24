import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { Capacitor } from '@capacitor/core';
if (Capacitor.isNativePlatform()) {
  void import('@capacitor/app').then(async ({ App }) => {
    await App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) window.dispatchEvent(new Event('focus'));
    });
    await App.addListener('backButton', ({ canGoBack }) => {
      if (!window.dispatchEvent(new Event('money-back-request', { cancelable: true }))) return;
      const state = history.state;
      if (state?.route === 'home' && !state.modal && !('onboardingStep' in state))
        void App.exitApp();
      else if (canGoBack) history.back();
      else void App.exitApp();
    });
  });
}
import './style.css';
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="app-shell">
        <h1>Ứng dụng cần tải lại</h1>
        <p role="alert">Không hiển thị được nội dung. Dữ liệu đã lưu vẫn ở trên thiết bị.</p>
        <button onClick={() => location.reload()}>Tải lại</button>
      </main>
    ) : (
      this.props.children
    );
  }
}
const root = createRoot(document.getElementById('root')!);
root.render(
  <Boundary>
    <App />
  </Boundary>,
);
