import { Component, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { exportToFile } from './ProjectList';

/** 想定外のエラーで画面全体が消えないようにし、編集内容を取り出せるようにする。 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null };
  static getDerivedStateFromError(e: Error): { message: string } { return { message: e.message }; }
  render(): ReactNode {
    if (this.state.message === null) return this.props.children;
    const { project, blobs, undo } = useStore.getState();
    return (
      <div className="empty" role="alert">
        <p>表示中にエラーが起きました。編集した内容は失われていません。</p>
        <div className="row">
          <button onClick={() => { undo(); this.setState({ message: null }); }}>直前の操作を取り消して戻る</button>
          {project && <button onClick={() => void exportToFile(project, blobs)}>プロジェクトファイルに書き出す</button>}
          <button onClick={() => location.reload()}>再読み込み</button>
        </div>
        <small>{this.state.message}</small>
      </div>
    );
  }
}
