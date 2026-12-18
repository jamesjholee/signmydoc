import React from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import PdfSigner from './PdfSigner.jsx';

createRoot(document.getElementById('root')).render(
  <>
    <PdfSigner />
    {/* Counts page visits once Web Analytics is enabled for the project on Vercel.
        Does nothing during local development. */}
    <Analytics />
  </>
);
