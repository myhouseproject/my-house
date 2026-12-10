// Building model 3D editor entry (lazy chunk). Implementation: ./editor/ (React UI) and ./scene/ (React-free core).
export { default } from './editor/ModelEditor';
import './commands.impl';   // installs the command bodies (lazy chunk) – an open editor always has them
