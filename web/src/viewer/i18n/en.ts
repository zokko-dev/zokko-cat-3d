/** 画面の文言（英語）。ほかの言語は、これと同じ形で書く */
export const en = {
  // 下の帯
  controls: 'Controls', settings: 'Settings', camera: 'Camera', support: 'Support on Ko-fi', language: 'Language',
  views: { whole: 'Full body', front: 'Front', left: 'Side', back: 'Back', top: 'Top', face: 'Face', paws: 'Paws', soles: 'Paw pads', low: 'Cat’s-eye view' }, rotate: 'Auto-rotate',
  open: 'Show', close: 'Hide', move: 'Move',
  // 画風
  style: 'Style', styles: { real: 'Realistic', paint: 'Painted', lite: 'Light' }, loadingPaint: 'Loading the painted style', styleFailed: 'This style could not be loaded. Check your connection and choose it again.',
  // 猫
  cat: 'Cat', breed: 'Type', breeds: { short: 'Japanese shorthair', coon: 'Maine Coon', kitten: 'Kitten' },
  coat: 'Coat', coats: { kijishiro: 'Brown tabby & white', kijitora: 'Brown tabby', chatora: 'Orange tabby', mike: 'Calico', hachiware: 'Tuxedo', black: 'Black', white: 'White', mainecoon: 'Maine Coon tabby' },
  pattern: 'Markings', furLength: 'Fur length', furDensity: 'Fur density', build: 'Build', eye: 'Eye color', eyes: { amber: 'Amber', yellow: 'Yellow', copper: 'Copper', green: 'Green', blue: 'Blue' },
  autoPupil: 'Pupils react to light', pupil: 'Pupil size',
  // 動き
  motion: 'Motion', action: 'Action',
  actions: {
    Idle: 'Do as it likes', Walk: 'Walk', Trot: 'Trot', Run: 'Run', Sprint: 'Sprint', Stalk: 'Stalk', TurnLeft: 'Turn left', TurnRight: 'Turn right', Jump: 'Jump', RunJump: 'Running jump', Righting: 'Midair righting', Land: 'Land', Sit: 'Sit', Loaf: 'Loaf', LieDown: 'Lie down', BellyUp: 'Belly up', BellyRub: 'Belly rub and swat', Sleep: 'Sleep', Stretch: 'Stretch', Yawn: 'Yawn', Groom: 'Groom', WashFace: 'Wash face', ScratchEar: 'Scratch ear', ScratchWall: 'Sharpen claws', Knead: 'Knead', Meow: 'Meow', Purr: 'Purr', Hiss: 'Hiss', Sniff: 'Sniff', LookAround: 'Look around', RollOver: 'Roll over', Pounce: 'Pounce', PawTap: 'Swat', PawSlap: 'Big swat', Rear: 'Rear up', ShakeBody: 'Shake', Climb: 'Climb', Eat: 'Eat', Drink: 'Drink', Toilet: 'Use the litter box', Rub: 'Rub against the post', TailQuiver: 'Quiver tail (hello)', HeadShake: 'Shake head', PawShake: 'Shake a wet paw', Sneeze: 'Sneeze', Hairball: 'Cough up a hairball', Flehmen: 'Flehmen (smell with mouth open)', Chatter: 'Chatter at birds',
  },
  speed: 'Speed', tail: 'Tail', tailAuto: 'Follow mood', emotion: 'Mood', emotions: { calm: 'Calm', happy: 'Happy', curious: 'Curious', alert: 'Alert', irritated: 'Irritated', hunting: 'Hunting', startled: 'Startled', sleepy: 'Sleepy' },
  reset: 'Back to the starting spot', stairs: 'Base of steps', summit: 'Top platform',
  // 光と描画
  lighting: 'Light and rendering', time: 'Time of day', times: { studio: 'Studio', morning: 'Morning', noon: 'Noon', evening: 'Evening', night: 'Night' },
  light: 'Light', rigs: { soft: 'Soft key light', side: 'From the side', back: 'Backlight', flat: 'Overcast', sun: 'Direct sun' },
  turn: 'Light angle', brightness: 'Brightness', quality: 'Quality', qualities: { ultra: 'Ultra (for photos)', high: 'High (default)', medium: 'Medium', low: 'Low' }, props: 'Show furniture',
  // 確認
  inspect: 'Inspect', pause: 'Pause', step: 'Next frame', slow: 'Slow motion', numbers: 'Numbers',
  layers: { bones: 'Bones', joints: 'Joints', wire: 'Wireframe', contacts: 'Contact points', ik: 'IK targets', colliders: 'Colliders' },
  stats: { triangles: 'Triangles', strands: 'Hairs', ratio: 'Pixel ratio', phase: 'Phase', pupil: 'Pupil', down: 'ground', up: 'air', load: 'load', slip: 'slip', feet: ['Hind L', 'Hind R', 'Front L', 'Front R'] },
  // 操作
  keys: [
    ['W A S D', 'Walk (relative to the camera)'], ['Shift', 'Run (keep holding to sprint)'], ['Ctrl', 'Stalk'], ['Space', 'Jump'], ['Hold Space', 'Coil up and leap higher. If a ledge is just out of reach, the cat catches it and climbs up'], ['J', 'Start upside down, twist in midair and land on all fours'], ['K', 'Go to the foot of the steps. Tap Space to jump up one step at a time'], ['L', 'Go to the top platform. Wait for the box to push the cat off'], ['E', 'Sit'], ['Q', 'Meow (no sound)'], ['F', 'Swat'], ['Hold F', 'Wind up one paw high, then let go to slap. Press again to keep slapping'], ['G', 'Groom'], ['R', 'Stretch'], ['T', 'Sharpen claws'], ['H', 'Roll onto the back. Stroke the chest for a squint. Touch the belly or press H again for a swat.'], ['Z', 'Sleep'], ['X', 'Hiss (no sound)'], ['C', 'Loaf'], ['1', 'Go to the bowl and eat'], ['2', 'Go to the bowl and drink'], ['3', 'Use the litter box: dig, squat, cover'], ['4', 'Rub cheeks on the post'], ['V', 'Change the camera'], ['B', 'Switch style (realistic / painted / light)'],
    ['Drag', 'Orbit'], ['Wheel', 'Zoom'], ['Right-drag', 'Pan'], ['Click', 'Make the cat look there'], ['Right-click', 'Make a sound there'],
  ] as [key: string, does: string][],
  gamepad: 'Gamepads work too: left stick to move, right stick for the camera, A to jump (hold to charge), RT to run.',
  touch: 'On a touch screen: tilt the pad a little to walk, all the way to run. Hold Jump to leap higher. Drag to look around, pinch to zoom.',
  // 画面のボタン。丸の中に入る短い言葉にする（ラテン文字で 8 字まで）
  pad: { bellyUp: 'Belly up', sit: 'Sit', loaf: 'Loaf', groom: 'Groom', sleep: 'Sleep', swat: 'Swat', jump: 'Jump' },
  // 読み込みと失敗
  loadingBody: 'Loading the body and fur', loadingMotion: 'Loading the animations', preparing: 'Getting ready to draw',
  noGpu: 'This page needs WebGPU or WebGL 2. Open it in a recent version of Chrome, Edge or Safari, or turn on hardware acceleration in your browser settings.',
  lost: 'Drawing stopped. Please reload the page. If it keeps happening, lower Quality in Settings or close other heavy apps.',
  failed: 'The page could not be loaded. If reloading does not help, please send this message to the developer:',
};
export type Words = typeof en;
