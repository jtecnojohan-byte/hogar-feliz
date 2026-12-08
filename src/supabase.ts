import 'react-native-url-polyfill/auto';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nzchedfhmaaptcjtvlzf.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_o_6P_Qta6ej6qw1yoiQ0Xw_CZlZ4SAt';

// Native auth tokens are stored in the OS-protected keystore/keychain.
// The web client keeps Supabase's browser storage behavior.
const secureAuthStorage = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    }),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    ...(Platform.OS === 'web' ? {} : { storage: secureAuthStorage }),
  },
});
