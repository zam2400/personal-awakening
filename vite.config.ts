import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// relative base: works on GitHub Pages sub-paths and at a domain root
export default defineConfig({ base: './', plugins: [react()] })
