import { describe, expect, it } from 'vitest';
import { fileName } from './index';

describe('the name of a piece', () => {
  it('keeps the title, without what a file system refuses', () => {
    expect(fileName('CV - Comptable (H/F/X)', 'pdf')).toBe('CV - Comptable (H F X).pdf');
    expect(fileName('Lettre - a:b*c?', 'docx')).toBe('Lettre - a b c.docx');
    expect(fileName('  ', 'pdf')).toBe('document.pdf');
  });

  it('drops the direction overrides and invisible marks of a title (review of phase 5)', () => {
    expect(fileName('CV - Comptable‮fdp.exe', 'pdf')).toBe('CV - Comptablefdp.exe.pdf');
    expect(fileName('CV - Comp​table﻿', 'pdf')).toBe('CV - Comptable.pdf');
  });
});
