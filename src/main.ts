import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles/app.css';
import { App } from './ui/app';

const canvas = document.getElementById('globe') as HTMLCanvasElement;
let app: App | undefined;
try {
  app = new App(canvas);
  app.boot();
} catch (e) {
  console.error(e);
  document.getElementById('nogl')!.hidden = false;
}
export { app };
