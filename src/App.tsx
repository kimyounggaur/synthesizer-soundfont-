import { ErrorBoundary } from './components/ErrorBoundary';
import { SynthLayout } from './components/SynthLayout';

export default function App() {
  return (
    <ErrorBoundary fallback={(retry) => (
      <main className="panel m-4 grid gap-3 p-5" role="alert" lang="ko">
        <h1 className="panel-title">워크스테이션을 열지 못했습니다</h1>
        <button type="button" className="soft-button w-fit px-3 py-2" onClick={retry}>다시 열기</button>
      </main>
    )}>
      <SynthLayout />
    </ErrorBoundary>
  );
}
