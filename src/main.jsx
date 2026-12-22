import React from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
// Calibrated's component styles and default tokens, then SignMyDoc's theme on top.
import '@jamesjholee/calibrated-react/styles.css';
import './theme.css';
import PdfSigner from './PdfSigner.jsx';

createRoot(document.getElementById('root')).render(
  <>
    <PdfSigner />
    {/* Counts page visits once Web Analytics is enabled for the project on Vercel.
        Does nothing during local development. */}
    <Analytics />
  </>
);
