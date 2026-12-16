import { readFileSync, writeFileSync } from 'fs'
import { resolve } from 'path'
import { createPublicKey } from 'node:crypto'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const packageJson = JSON.parse(
    readFileSync(resolve(__dirname, 'package.json'), 'utf-8')
  )
  const packageVersion = packageJson.version
  const rawExtensionKey = env.GOOGLE_EXTENSION_KEY?.trim() ?? ''
  const normalizedExtensionKey = rawExtensionKey
    .replace(/^['"]|['"]$/g, '')
    .replace(/%+$/, '')
    .trim()
  const configuredKey = normalizedExtensionKey && normalizedExtensionKey !== 'your_extension_key_here'
    ? normalizedExtensionKey : JSON.parse(readFileSync(resolve(__dirname,'public/manifest.json'),'utf-8')).key
  // Never silently drop the public key: that would change the unpacked extension ID.
  if (typeof configuredKey !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(configuredKey))
    throw new Error('Invalid extension public key')
  const der = Buffer.from(configuredKey,'base64')
  const publicKey = createPublicKey({key:der,format:'der',type:'spki'})
  if (!publicKey.export({format:'der',type:'spki'}).equals(der))
    throw new Error('Extension key must be canonical DER SPKI public key')

  return {
    build: {
      sourcemap: false,
      target: 'es2021',
    },
    define: {
      __GOOGLE_CLIENT_ID__: JSON.stringify(env.GOOGLE_CLIENT_ID || ''),
      __GOOGLE_CLIENT_SCOPES__: JSON.stringify(
        env.GOOGLE_CLIENT_SCOPES ||
          'https://www.googleapis.com/auth/calendar.events.readonly,https://www.googleapis.com/auth/gmail.readonly'
      ),
    },
    plugins: [
      react(),
      {
        name: 'inject-manifest-values',
        closeBundle() {
          const manifestPath = resolve(__dirname, 'dist/manifest.json')
          try {
            const manifestObj = JSON.parse(readFileSync(manifestPath, 'utf-8'))

            // package.json is the canonical project version.
            manifestObj.version = packageVersion

            // Inject or strip Google OAuth2 config based on env presence
            if (env.GOOGLE_CLIENT_ID) {
              manifestObj.oauth2.client_id = env.GOOGLE_CLIENT_ID
            } else {
              delete manifestObj.oauth2
              // Keep identity for user-configured web OAuth in Cloud Sync.
            }

            // All default builds use the checked-in project public key.
            manifestObj.key = configuredKey

            writeFileSync(manifestPath, JSON.stringify(manifestObj, null, 2) + '\n')
            console.log('manifest.json injected')
          } catch (error) {
            throw new Error('Failed to inject manifest values: '+String(error))
          }
        }
      }
    ],
  }
})
