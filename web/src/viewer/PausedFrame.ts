import type { Camera } from 'three';

/** 一時停止中も視点・操作は毎回調べ、同じ絵が続いたときだけ描画を休む。 */
export class PausedFrame {
  private readonly matrices = new Float32Array(48);
  private revision = -1;
  private remaining = 0;

  invalidate(): void { this.remaining = 3; }

  /** 影は 1 枚前の地図を読む。変更のあと 3 枚は描いてから止める（CatViewer.shot と同じ）。 */
  needsDraw(camera: Camera, revision: number): boolean {
    if (revision !== this.revision) {
      this.revision = revision;
      this.invalidate();
    }
    // カメラの追従は漸近的。GPU に渡る精度で変化が止まるまで待つ。
    for (let i = 0; i < this.matrices.length; i++) {
      const m = i < 16 ? camera.matrixWorld : i < 32 ? camera.matrixWorldInverse : camera.projectionMatrix;
      const value = Math.fround(m.elements[i % 16]);
      if (this.matrices[i] === value) continue;
      this.matrices[i] = value;
      this.invalidate();
    }
    if (!this.remaining) return false;
    this.remaining--;
    return true;
  }
}
