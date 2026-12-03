// Petir Circuit v2 — keyboard and mouse input.
// Arrow keys / WASD drive, Space boosts, M mutes, Enter confirms.
// Clickable rectangles are registered by the menus each frame; a click
// reports the id of the topmost rect under the pointer.
export class Input {
  constructor(canvas) {
    this.keys = {};
    this.clicks = [];
    this.hot = [];
    this.mx = 0;
    this.my = 0;
    canvas.addEventListener("mousemove", (e) => {
      const r = canvas.getBoundingClientRect();
      this.mx = ((e.clientX - r.left) / r.width) * canvas.width;
      this.my = ((e.clientY - r.top) / r.height) * canvas.height;
    });
    canvas.addEventListener("mousedown", (e) => {
      const r = canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * canvas.width;
      const y = ((e.clientY - r.top) / r.height) * canvas.height;
      for (let i = this.hot.length - 1; i >= 0; i--) {
        const h = this.hot[i];
        if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) {
          this.clicks.push(h.id);
          return;
        }
      }
    });
    window.addEventListener("keydown", (e) => {
      this.keys[e.code] = true;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", (e) => {
      this.keys[e.code] = false;
    });
  }

  drive() {
    return {
      up: !!(this.keys.ArrowUp || this.keys.KeyW),
      down: !!(this.keys.ArrowDown || this.keys.KeyS),
      left: !!(this.keys.ArrowLeft || this.keys.KeyA),
      right: !!(this.keys.ArrowRight || this.keys.KeyD),
      boost: !!this.keys.Space,
    };
  }

  pressed(code) {
    if (this.keys[code]) {
      this.keys[code] = false;
      return true;
    }
    return false;
  }

  clicked(id) {
    const i = this.clicks.indexOf(id);
    if (i >= 0) {
      this.clicks.splice(i, 1);
      return true;
    }
    return false;
  }

  hover(id) {
    for (const h of this.hot) {
      if (h.id === id && this.mx >= h.x && this.mx <= h.x + h.w && this.my >= h.y && this.my <= h.y + h.h) {
        return true;
      }
    }
    return false;
  }

  // Called by the renderer at the start of each draw: the clickable rects
  // are re-registered fresh every frame, so a click always tests the
  // rects from the last completed draw.
  beginDraw() {
    this.hot = [];
    if (this.clicks.length > 20) this.clicks.splice(0, this.clicks.length - 20);
  }

  register(id, x, y, w, h) {
    this.hot.push({ id, x, y, w, h });
  }
}
