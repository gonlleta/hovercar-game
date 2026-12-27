export class Input {
  constructor() {
    this.up = false; this.down = false; this.laneDelta = 0;
    addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if (k === 'w') this.up = true;
      else if (k === 's') this.down = true;
      else if (!e.repeat && (k === 'arrowleft' || k === 'a')) this.laneDelta -= 1;
      else if (!e.repeat && (k === 'arrowright' || k === 'd')) this.laneDelta += 1;
      else if (k === 'arrowup') this.up = true;
      else if (k === 'arrowdown') this.down = true;
    });
    addEventListener('keyup', e => {
      const k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') this.up = false;
      if (k === 's' || k === 'arrowdown') this.down = false;
    });
  }
  consumeLane() { const d = Math.sign(this.laneDelta); this.laneDelta = 0; return d; }
}
