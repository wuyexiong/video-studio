import React from 'react';
import { createRoot } from 'react-dom/client';
import { ReviewApp } from './ReviewApp';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<ReviewApp />);
}
