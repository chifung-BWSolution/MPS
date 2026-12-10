import { VideoWorkflowProvider } from '@/hooks/useVideoWorkflow';
import { VideoChannelsList } from './VideoChannelsList';

/**
 * 頻道設定現在由「設置」（`#settings/channels`）渲染，不再是影片模組的子頁。
 * `VideoChannelsList` 依賴 `useVideoWorkflow`，所以要在這裡補回 Provider，
 * 否則直接掛在 SettingsModule 會拋 "must be used within VideoWorkflowProvider"。
 */
export function VideoChannelsSettingsPage() {
  return (
    <VideoWorkflowProvider>
      <VideoChannelsList />
    </VideoWorkflowProvider>
  );
}
