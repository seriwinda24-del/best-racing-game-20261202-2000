// Input: keyboard (arrows / WASD, Space handbrake, P pause, R restart,
// Enter confirm, M mute) plus mouse clicks on menu buttons. One object is
// read by the race step each frame.
export function makeInput() {
  return {
    keys: new Set(),
    steer: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
    mouse: { x: 0, y: 0, clicked: false, down: false },
    pressed: new Set(), // keys pressed since last consume
  };
}

const STEER_KEYS = ['ArrowLeft', 'ArrowRight', 'a', 'A', 'd', 'D'];
const THROTTLE_KEYS = ['ArrowUp', 'w', 'W'];
const BRAKE_KEYS = ['ArrowDown', 's', 'S'];

export function attachInput(input, canvas) {
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
      e.preventDefault();
    }
    if (!e.repeat) input.pressed.add(e.key);
    input.keys.add(e.key);
  });
  window.addEventListener('keyup', (e) => {
    input.keys.delete(e.key);
  });
  window.addEventListener('blur', () => {
    input.keys.clear();
  });
  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    input.mouse.x = (e.clientX - r.left) * (canvas.width / r.width);
    input.mouse.y = (e.clientY - r.top) * (canvas.height / r.height);
  });
  canvas.addEventListener('mousedown', (e) => {
    const r = canvas.getBoundingClientRect();
    input.mouse.x = (e.clientX - r.left) * (canvas.width / r.width);
    input.mouse.y = (e.clientY - r.top) * (canvas.height / r.height);
    input.mouse.down = true;
    input.mouse.clicked = true;
  });
  window.addEventListener('mouseup', () => {
    input.mouse.down = false;
  });
}

function down(input, list) {
  return list.some((k) => input.keys.has(k));
}

// Refresh the analogue control values from the held keys.
export function pollInput(input) {
  let steer = 0;
  if (down(input, ['ArrowLeft', 'a', 'A'])) steer -= 1;
  if (down(input, ['ArrowRight', 'd', 'D'])) steer += 1;
  input.steer = steer;
  input.throttle = down(input, THROTTLE_KEYS) ? 1 : 0;
  input.brake = down(input, BRAKE_KEYS) ? 1 : 0;
  input.handbrake = input.keys.has(' ');
}

export function consumePress(input, key) {
  if (input.pressed.has(key)) {
    input.pressed.delete(key);
    return true;
  }
  return false;
}

export function consumeClick(input) {
  if (input.mouse.clicked) {
    input.mouse.clicked = false;
    return true;
  }
  return false;
}

export function endFrame(input) {
  input.pressed.clear();
  input.mouse.clicked = false;
}

export { STEER_KEYS };
