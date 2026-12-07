import { useCallback, useEffect, useRef, useState } from 'react';
import { framer } from '@framer/plugin';

const API_BASE =
  import.meta.env.VITE_FRAMER_PLUGIN_API ||
  'https://kwcevjcmdjadhrygjyfp.supabase.co/functions/v1/framer-plugin';
const TOKEN_KEY = 'alt-pilot-plugin-token';

type TaskItem = {
  suggestion_id: string;
  image_url: string;
  before_alt: string;
  after_alt: string;
  external_object_id: string;
  page_url: string;
  mapping_note: string;
};

type Task = {
  id: string;
  payload: TaskItem[];
};

type Heartbeat = {
  ok: boolean;
  online: boolean;
  site_target_id: string;
  task: Task | null;
};

async function callApi<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(API_BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...body }),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || payload.ok === false) {
    throw new Error(String(payload.error || `HTTP ${response.status}`));
  }
  return payload as T;
}

export function App() {
  const [projectName, setProjectName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('正在讀取 Framer 專案…');
  const [task, setTask] = useState<Task | null>(null);
  const [written, setWritten] = useState(0);
  const [lastSeen, setLastSeen] = useState('');
  const taskRef = useRef<string>('');

  const heartbeat = useCallback(async (activeToken: string) => {
    const data = await callApi<Heartbeat>('heartbeat', {
      token: activeToken,
      project_id: projectId,
    });
    setLastSeen(new Date().toLocaleTimeString());
    if (data.task) {
      setTask(data.task);
      setStatus('已收到 ALT，請確認後寫入');
    } else {
      setStatus('已連接 MPS，等待 ALT');
    }
  }, [projectId]);

  useEffect(() => {
    void framer.showUI({ position: 'top right', width: 380, height: 560, resizable: true });
    void framer
      .getProjectInfo()
      .then((info) => {
        setProjectName(info.name);
        setProjectId(info.id);
        setStatus(token ? '正在連接 MPS…' : '請在 MPS 產生配對碼');
      })
      .catch((caught) => setError(caught instanceof Error ? caught.message : String(caught)));
  }, [token]);

  useEffect(() => {
    if (!token || !projectId) return;
    let cancelled = false;
    const tick = async () => {
      try {
        await heartbeat(token);
        if (!cancelled) setError('');
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
          setStatus('未連接 MPS');
        }
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token, projectId, heartbeat]);

  useEffect(() => {
    if (!task || !task.payload.length) return;
    if (taskRef.current === task.id) return;
    taskRef.current = task.id;
    const first = task.payload[0];
    if (first?.external_object_id) {
      void framer
        .navigateTo(first.external_object_id, { select: true, zoomIntoView: true })
        .catch(() => undefined);
    }
  }, [task]);

  const pair = async () => {
    if (!projectId) {
      setError('尚未取得 Framer 專案 ID');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await callApi<{ token: string; project_id: string }>('pair', {
        code,
        project_id: projectId,
        project_name: projectName,
      });
      localStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token);
      setCode('');
      setStatus('已配對，等待 ALT');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const complete = async (nextStatus: 'completed' | 'cancelled' | 'failed', result?: unknown) => {
    if (!token || !task) return;
    setBusy(true);
    setError('');
    try {
      await callApi('complete', {
        token,
        task_id: task.id,
        status: nextStatus,
        result: result ?? null,
      });
      setTask(null);
      setWritten(0);
      setStatus(nextStatus === 'completed' ? '已寫入，請在 Framer 檢查' : '已取消，沒有寫入');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const applyTask = async () => {
    if (!task || !token) return;
    setBusy(true);
    setError('');
    const results: Array<{ suggestion_id: string; ok: boolean; error?: string }> = [];
    try {
      for (const item of task.payload) {
        try {
          if (!item.external_object_id) throw new Error('缺少 Framer node id');
          const updated = await framer.setAttributes(item.external_object_id, {
            altText: item.after_alt,
          } as never);
          if (!updated) throw new Error('Framer 沒有回傳更新後的節點');
          results.push({ suggestion_id: item.suggestion_id, ok: true });
          setWritten((count) => count + 1);
        } catch (caught) {
          results.push({
            suggestion_id: item.suggestion_id,
            ok: false,
            error: caught instanceof Error ? caught.message : String(caught),
          });
        }
      }
      const okCount = results.filter((row) => row.ok).length;
      await complete(okCount > 0 ? 'completed' : 'failed', {
        written: okCount,
        total: task.payload.length,
        results,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="app">
      <header className="header">
        <div>
          <p className="eyebrow">ALT Pilot</p>
          <h1>{projectName || 'Framer 專案'}</h1>
        </div>
        <span className={token ? 'dot dot-on' : 'dot dot-off'} title={token ? '已配對' : '未配對'} />
      </header>

      <p className="status">{status}</p>
      {lastSeen ? <p className="meta">最後連接：{lastSeen}</p> : null}

      {!token ? (
        <section className="card">
          <h2>配對 MPS</h2>
          <p className="hint">在 MPS 的「Framer 插件」視窗按「產生配對碼」，然後貼到這裡。</p>
          <input
            className="code"
            inputMode="numeric"
            maxLength={6}
            placeholder="6 位配對碼"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
          />
          <button className="primary" disabled={busy || code.length < 6} onClick={() => void pair()}>
            {busy ? '配對中…' : '配對'}
          </button>
        </section>
      ) : null}

      {task ? (
        <section className="card">
          <div className="task-head">
            <h2>待確認 ALT</h2>
            <span className="count">{task.payload.length} 張</span>
          </div>
          <p className="hint">按「確認寫入」才會修改 Framer；按取消不寫。</p>
          <div className="items">
            {task.payload.map((item) => (
              <article className="item" key={item.suggestion_id}>
                <p className="filename">{item.image_url.split('/').pop() || '圖片'}</p>
                <p className="before">目前：{item.before_alt || '（空白）'}</p>
                <p className="after">建議：{item.after_alt}</p>
                {item.mapping_note ? <p className="note">{item.mapping_note}</p> : null}
              </article>
            ))}
          </div>
          <div className="actions">
            <button className="secondary" disabled={busy} onClick={() => void complete('cancelled')}>
              取消
            </button>
            <button className="primary" disabled={busy} onClick={() => void applyTask()}>
              {busy ? `寫入中… ${written}/${task.payload.length}` : '確認寫入'}
            </button>
          </div>
        </section>
      ) : null}

      {error ? <p className="error">{error}</p> : null}

      {token ? (
        <button
          className="link"
          onClick={() => {
            localStorage.removeItem(TOKEN_KEY);
            setToken('');
            setTask(null);
            setStatus('已中斷配對');
          }}
        >
          中斷配對
        </button>
      ) : null}
    </main>
  );
}
