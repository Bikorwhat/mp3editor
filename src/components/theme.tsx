'use client';
import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
export function Theme() { const [light, setLight] = useState(false); useEffect(() => { setLight(localStorage.getItem('wavecut-theme') === 'light'); }, []); useEffect(() => { document.documentElement.dataset.theme = light ? 'light' : 'dark'; }, [light]); return <button className="icon-button" aria-label={`Use ${light ? 'dark' : 'light'} theme`} onClick={() => { localStorage.setItem('wavecut-theme', light ? 'dark' : 'light'); setLight(!light); }}>{light ? <Moon size={19} /> : <Sun size={19} />}</button>; }
