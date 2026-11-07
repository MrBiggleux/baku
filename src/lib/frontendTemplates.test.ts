import { describe, expect, it } from 'vitest';
import {
  createViteSpec,
  esprojText,
  FRONTEND_TEMPLATES,
  isFrontendTemplate,
} from './frontendTemplates';
import { templateCategory } from './templateIcons';

describe('front-end project templates', () => {
  it('creates a React project with Vite', () => {
    expect(createViteSpec('vite:react-ts', 'src/shop-admin', '/w')).toMatchObject({
      program: 'npm',
      args: ['create', 'vite@latest', 'src/shop-admin', '--', '--template', 'react-ts'],
      cwd: '/w',
    });
    expect(isFrontendTemplate('vite:react')).toBe(true);
    expect(isFrontendTemplate('webapi')).toBe(false);
    expect(esprojText()).toContain('Microsoft.VisualStudio.JavaScript.Sdk');
  });

  it('are listed with the web templates', () => {
    expect(FRONTEND_TEMPLATES.map((t) => templateCategory(t))).toEqual(['web', 'web', 'web']);
  });
});
