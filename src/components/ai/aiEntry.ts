// The one entry of the AI chat (issue #58), loaded on first use by the panel registry, Settings ›
// AI and the palette commands: everything of the chat (its store, the kit's AI layer, the review
// window) is in this lazy chunk only, never on the start-up path. (A second lazy entry would share
// these modules, and the bundler would then move them into the start-up chunk.)
export { default as AiPanel } from './AiPanel';
export { default as AiSettings } from './AiSettings';
export {
  explainOutput,
  explainProfile,
  explainStack,
  runAction,
  useAiChat,
} from '../../store/aiChat';
