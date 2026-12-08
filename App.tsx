
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  Switch,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { supabase } from './src/supabase';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';

type Household = {
  id: string;
  name: string;
  invite_code: string;
  owner_id: string;
};

type Task = {
  id: string;
  title: string;
  completed: boolean;
  created_at: string;
  assigned_to?: string | null;
  due_date?: string;
};

type HouseholdMember = { user_id: string; display_name: string; role?: string };
type BotPreference = { available_days: number[]; preferred_keywords: string[]; avoided_keywords: string[]; max_tasks_per_week: number };
type BotSettings = { enabled: boolean; balance_weight: number; rotation_weight: number; availability_weight: number; max_tasks_per_day: number; fairness_window_days: number };
type BotHistoryEntry = { new_assignee: string | null; changed_at: string };
const DEFAULT_BOT_SETTINGS: BotSettings = { enabled: true, balance_weight: 0.5, rotation_weight: 0.3, availability_weight: 0.2, max_tasks_per_day: 3, fairness_window_days: 14 };
const DEFAULT_BOT_PREFERENCE: BotPreference = { available_days: [0,1,2,3,4,5,6], preferred_keywords: [], avoided_keywords: [], max_tasks_per_week: 7 };
type TaskSuggestion = { task: Task; member: HouseholdMember; score: number; reason: string };

type ShoppingItem = {
  id: string;
  name: string;
  completed: boolean;
  created_at: string;
};

export default function App() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [itemName, setItemName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [language, setLanguage] = useState<'es' | 'en'>('es');
  const [darkMode, setDarkMode] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricPassword, setBiometricPassword] = useState('');

  const [userId, setUserId] = useState<string | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [household, setHousehold] = useState<Household | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [tab, setTab] = useState<'tasks' | 'shopping'>('tasks');
  const [screen, setScreen] = useState<'home' | 'tasks' | 'shopping' | 'profile' | 'hogarbot'>('home');
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [memberPreferences, setMemberPreferences] = useState<Record<string, BotPreference>>({});
  const [botSettings, setBotSettings] = useState<BotSettings>(DEFAULT_BOT_SETTINGS);
  const [botHistory, setBotHistory] = useState<BotHistoryEntry[]>([]);
  const [isHouseholdAdmin, setIsHouseholdAdmin] = useState(false);
  const [availableDaysInput, setAvailableDaysInput] = useState('0,1,2,3,4,5,6');
  const [preferredKeywordsInput, setPreferredKeywordsInput] = useState('');
  const [avoidedKeywordsInput, setAvoidedKeywordsInput] = useState('');
  const [maxTasksPerWeekInput, setMaxTasksPerWeekInput] = useState('7');
  const [maxTasksPerDayInput, setMaxTasksPerDayInput] = useState('3');
  const [fairnessWindowInput, setFairnessWindowInput] = useState('14');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const t = (es: string, en: string) => language === 'es' ? es : en;

  useEffect(() => {
    SecureStore.getItemAsync('hogar-feliz-biometric-enabled').then((value) => setBiometricEnabled(value === 'true')).catch(() => setBiometricEnabled(false));
  }, []);

  useEffect(() => {
    SecureStore.getItemAsync('hogar-feliz-dark-mode').then((value) => setDarkMode(value === 'true')).catch(() => setDarkMode(false));
  }, []);

  useEffect(() => {
    SecureStore.getItemAsync('hogar-feliz-language')
      .then((value) => { if (value === 'es' || value === 'en') setLanguage(value); })
      .catch(() => {});
  }, []);

  const signInWithBiometrics = () => run(async () => {
    const storedEmail = await SecureStore.getItemAsync('hogar-feliz-biometric-email');
    const storedPassword = await SecureStore.getItemAsync('hogar-feliz-biometric-password');
    if (!storedEmail || !storedPassword) {
      await SecureStore.deleteItemAsync('hogar-feliz-biometric-enabled');
      setBiometricEnabled(false);
      throw new Error(t('Vuelve a iniciar sesión con tu correo y contraseña para configurar la biometría.', 'Sign in with your email and password again to set up biometrics.'));
    }
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: t('Confirma tu identidad para entrar a Hogar Feliz', 'Verify your identity to sign in to Hogar Feliz'), cancelLabel: t('Cancelar', 'Cancel'), disableDeviceFallback: true });
    if (!result.success) return;
    const { data, error } = await supabase.auth.signInWithPassword({ email: storedEmail, password: storedPassword });
    if (error) throw error;
    const user = data.session?.user;
    if (!user) throw new Error(t('No se pudo iniciar sesión.', 'Could not sign in.'));
    setUserId(user.id);
    setSessionEmail(user.email ?? storedEmail);
    await loadHousehold(user.id);
  });

  const configureBiometrics = () => run(async () => {
    if (biometricEnabled) {
      await SecureStore.deleteItemAsync('hogar-feliz-biometric-enabled');
      await SecureStore.deleteItemAsync('hogar-feliz-biometric-email');
      await SecureStore.deleteItemAsync('hogar-feliz-biometric-password');
      setBiometricEnabled(false);
      setBiometricPassword('');
      Alert.alert(t('Biometría desactivada', 'Biometrics disabled'), t('Podrás seguir entrando con tu correo y contraseña.', 'You can continue signing in with your email and password.'));
      return;
    }
    if (!biometricPassword) throw new Error(t('Escribe tu contraseña actual para activar la biometría.', 'Enter your current password to enable biometrics.'));
    if (!(await LocalAuthentication.hasHardwareAsync()) || !(await LocalAuthentication.isEnrolledAsync())) throw new Error(t('Este dispositivo no tiene huella o reconocimiento facial configurado en Android.', 'This device has no fingerprint or face recognition configured in Android.'));
    const check = await LocalAuthentication.authenticateAsync({ promptMessage: t('Confirma tu identidad', 'Verify your identity'), cancelLabel: t('Cancelar', 'Cancel'), disableDeviceFallback: true });
    if (!check.success) return;
    const { data, error } = await supabase.auth.signInWithPassword({ email: sessionEmail ?? '', password: biometricPassword });
    if (error) throw error;
    const verifiedEmail = data.session?.user?.email;
    if (!verifiedEmail) throw new Error(t('No se pudo verificar tu cuenta.', 'Could not verify your account.'));
    await SecureStore.setItemAsync('hogar-feliz-biometric-email', verifiedEmail);
    await SecureStore.setItemAsync('hogar-feliz-biometric-password', biometricPassword);
    await SecureStore.setItemAsync('hogar-feliz-biometric-enabled', 'true');
    setBiometricEnabled(true);
    setBiometricPassword('');
    Alert.alert(t('Biometría activada', 'Biometrics enabled'), t('La próxima vez podrás iniciar sesión con tu huella o rostro.', 'Next time, you can sign in with your fingerprint or face.'));
  });

  const changeLanguage = async (next: 'es' | 'en') => {
    setLanguage(next);
    try { await SecureStore.setItemAsync('hogar-feliz-language', next); }
    catch { Alert.alert(t('Aviso', 'Notice'), t('No se pudo guardar el idioma en este dispositivo.', 'Could not save the language on this device.')); }
  };

  const changeDarkMode = async (next: boolean) => {
    setDarkMode(next);
    try { await SecureStore.setItemAsync('hogar-feliz-dark-mode', String(next)); }
    catch { setDarkMode(!next); Alert.alert(t('Aviso', 'Notice'), t('No se pudo guardar el tema en este dispositivo.', 'Could not save this appearance setting on your device.')); }
  };

  const changeEmail = () => run(async () => {
    const value = newEmail.trim().toLowerCase();
    if (!value || !value.includes('@')) throw new Error(t('Escribe un correo válido.', 'Enter a valid email address.'));
    const { error } = await supabase.auth.updateUser({ email: value });
    if (error) throw error;
    setNewEmail('');
    Alert.alert(t('Revisa tus correos', 'Check your inboxes'), t('Supabase enviará mensajes de confirmación según la configuración de seguridad del proyecto. El correo cambiará cuando completes la verificación.', 'Supabase will send confirmation messages according to your project security settings. Your email changes after verification.'));
  });

  const changePassword = () => run(async () => {
    if (newPassword.length < 8) throw new Error(t('La nueva contraseña debe tener al menos 8 caracteres.', 'Your new password must have at least 8 characters.'));
    if (newPassword !== confirmPassword) throw new Error(t('Las contraseñas no coinciden.', 'The passwords do not match.'));
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    if (biometricEnabled) await SecureStore.setItemAsync('hogar-feliz-biometric-password', newPassword);
    setNewPassword('');
    setConfirmPassword('');
    Alert.alert(t('Contraseña actualizada', 'Password updated'), t('Tu contraseña se cambió correctamente.', 'Your password was changed successfully.'));
  });

  const loadHogarBotData = async (householdId: string, id: string, ownerId: string) => {
    const { data: ownMembership, error: ownMembershipError } = await supabase
      .from('household_members').select('role')
      .eq('household_id', householdId).eq('user_id', id).maybeSingle();
    if (ownMembershipError) throw ownMembershipError;
    const admin = ownerId === id || ownMembership?.role === 'Administrador';
    setIsHouseholdAdmin(admin);

    const [preferencesResult, settingsResult, historyResult] = await Promise.all([
      supabase.from('hogarbot_member_preferences')
        .select('user_id, available_days, preferred_keywords, avoided_keywords, max_tasks_per_week')
        .eq('household_id', householdId),
      supabase.from('hogarbot_settings').select('*').eq('household_id', householdId).maybeSingle(),
      supabase.from('hogarbot_assignment_history').select('new_assignee, changed_at')
        .eq('household_id', householdId)
        .gte('changed_at', new Date(Date.now() - 90 * 86400000).toISOString())
        .order('changed_at', { ascending: false }).limit(500),
    ]);
    if (preferencesResult.error) throw preferencesResult.error;
    if (settingsResult.error) throw settingsResult.error;
    if (historyResult.error) throw historyResult.error;

    const preferences: Record<string, BotPreference> = {};
    (preferencesResult.data || []).forEach((row: any) => {
      preferences[row.user_id] = {
        available_days: row.available_days || DEFAULT_BOT_PREFERENCE.available_days,
        preferred_keywords: row.preferred_keywords || [],
        avoided_keywords: row.avoided_keywords || [],
        max_tasks_per_week: row.max_tasks_per_week || 7,
      };
    });
    setMemberPreferences(preferences);
    const mine = preferences[id] || DEFAULT_BOT_PREFERENCE;
    setAvailableDaysInput(mine.available_days.join(','));
    setPreferredKeywordsInput(mine.preferred_keywords.join(', '));
    setAvoidedKeywordsInput(mine.avoided_keywords.join(', '));
    setMaxTasksPerWeekInput(String(mine.max_tasks_per_week));

    let settings = settingsResult.data as BotSettings | null;
    if (!settings && admin) {
      const { data, error } = await supabase.from('hogarbot_settings')
        .upsert({ household_id: householdId, ...DEFAULT_BOT_SETTINGS, updated_by: id }, { onConflict: 'household_id' })
        .select('*').single();
      if (error) throw error;
      settings = data as BotSettings;
    }
    setBotSettings(settings || DEFAULT_BOT_SETTINGS);
    setMaxTasksPerDayInput(String(settings?.max_tasks_per_day ?? 3));
    setFairnessWindowInput(String(settings?.fairness_window_days ?? 14));
    setBotHistory((historyResult.data || []) as BotHistoryEntry[]);
  };

  const saveBotPreferences = () => run(async () => {
    if (!household || !userId) return;
    const days = [...new Set(availableDaysInput.split(',').map((v) => Number(v.trim())).filter((v) => Number.isInteger(v) && v >= 0 && v <= 6))];
    if (!days.length) throw new Error('Selecciona al menos un día disponible (0=domingo, 6=sábado).');
    const preferred = preferredKeywordsInput.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
    const avoided = avoidedKeywordsInput.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
    const weeklyLimit = Number(maxTasksPerWeekInput);
    if (!Number.isInteger(weeklyLimit) || weeklyLimit < 1 || weeklyLimit > 35) throw new Error('El máximo semanal debe estar entre 1 y 35.');
    const next: BotPreference = { available_days: days, preferred_keywords: preferred, avoided_keywords: avoided, max_tasks_per_week: weeklyLimit };
    const { error } = await supabase.from('hogarbot_member_preferences').upsert({
      household_id: household.id, user_id: userId, ...next, updated_at: new Date().toISOString(),
    }, { onConflict: 'household_id,user_id' });
    if (error) throw error;
    setMemberPreferences((current) => ({ ...current, [userId]: next }));
    Alert.alert('Preferencias guardadas', 'HogarBot tendrá en cuenta tu disponibilidad y tus preferencias.');
  });

  const saveBotSettings = () => run(async () => {
    if (!household || !userId || !isHouseholdAdmin) return;
    const maxPerDay = Number(maxTasksPerDayInput);
    const windowDays = Number(fairnessWindowInput);
    if (!Number.isInteger(maxPerDay) || maxPerDay < 1 || maxPerDay > 10) throw new Error('El máximo diario debe estar entre 1 y 10.');
    if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 90) throw new Error('La ventana de rotación debe estar entre 1 y 90 días.');
    const next: BotSettings = { ...botSettings, max_tasks_per_day: maxPerDay, fairness_window_days: windowDays };
    const { error } = await supabase.from('hogarbot_settings').upsert({
      household_id: household.id, ...next, updated_by: userId, updated_at: new Date().toISOString(),
    }, { onConflict: 'household_id' });
    if (error) throw error;
    setBotSettings(next);
    Alert.alert('Ajustes actualizados', 'La configuración general de HogarBot quedó guardada.');
  });

  const loadHousehold = useCallback(async (id: string, preferredHouseholdId?: string) => {
    const [{ data: authData }, { data: ownProfile }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from('profiles').select('display_name').eq('user_id', id).maybeSingle(),
    ]);
    const savedName = ownProfile?.display_name?.trim() || authData.user?.user_metadata?.display_name?.trim() || authData.user?.email?.split('@')[0] || '';
    if (savedName) {
      setDisplayName(savedName);
      if (!ownProfile?.display_name?.trim()) {
        const { error: profileSaveError } = await supabase.from('profiles').upsert({ user_id: id, display_name: savedName }, { onConflict: 'user_id' });
        if (profileSaveError) console.warn('No se pudo guardar el perfil:', profileSaveError.message);
      }
    }
    let householdId = preferredHouseholdId;

    // Después de crear/unirse, usa directamente el UUID devuelto por la función RPC.
    // En inicios de sesión posteriores, recupera la membresía habitual.
    if (!householdId) {
      const { data: membership, error: memberError } = await supabase
        .from('household_members')
        .select('household_id')
        .eq('user_id', id)
        .limit(1)
        .maybeSingle();

      if (memberError) throw memberError;

      if (!membership?.household_id) {
        setHousehold(null);
        setTasks([]);
        setItems([]);
        setMembers([]);
        return;
      }
      householdId = membership.household_id;
    }

    const { data: home, error: homeError } = await supabase
      .from('households')
      .select('id, name, invite_code, owner_id')
      .eq('id', householdId)
      .maybeSingle();

    if (homeError) throw homeError;
    if (!home) {
      throw new Error('El hogar se creó, pero no se pudo cargar. Revisa los permisos de lectura de households.');
    }

    setHousehold(home as Household);
    await Promise.all([loadLists(home.id), loadMembers(home.id)]);
    await loadHogarBotData(home.id, id, home.owner_id);
  }, []);

  const loadMembers = async (householdId: string) => {
    const { data: membershipRows, error: memberError } = await supabase
      .from('household_members')
      .select('user_id, role')
      .eq('household_id', householdId);
    if (memberError) throw memberError;
    const ids = (membershipRows || []).map((row: { user_id: string }) => row.user_id);
    const rolesById = new Map<string, string>();
    (membershipRows || []).forEach((row: { user_id: string; role: string }) => rolesById.set(row.user_id, row.role));
    if (!ids.length) { setMembers([]); return; }
    // Los perfiles pueden estar protegidos por RLS. La lista de membresías
    // sigue siendo suficiente para proponer tareas sin exponer datos privados.
    const { data: profileRows, error: profileError } = await supabase
      .from('profiles')
      .select('user_id, display_name')
      .in('user_id', ids);

    const namesById = new Map<string, string>();
    if (!profileError) {
      (profileRows || []).forEach((profile: { user_id: string; display_name: string | null }) => {
        namesById.set(profile.user_id, profile.display_name?.trim() || 'Integrante');
      });
    }

    setMembers(ids.map((memberId) => ({
      user_id: memberId,
      display_name: namesById.get(memberId) || 'Integrante',
      role: rolesById.get(memberId) || 'Miembro',
    })));
  };

  const loadLists = async (householdId: string) => {
    const [taskResult, shoppingResult] = await Promise.all([
      supabase
        .from('tasks')
        .select('id, title, completed, created_at, assigned_to, due_date')
        .eq('household_id', householdId)
        .order('created_at', { ascending: false }),
      supabase
        .from('shopping_items')
        .select('id, name, completed, created_at')
        .eq('household_id', householdId)
        .order('created_at', { ascending: false }),
    ]);

    if (taskResult.error) throw taskResult.error;
    if (shoppingResult.error) throw shoppingResult.error;

    setTasks((taskResult.data || []) as Task[]);
    setItems((shoppingResult.data || []) as ShoppingItem[]);
  };

  useEffect(() => {
    let active = true;

    const init = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;

        const user = data.session?.user;

        if (user && active) {
          setUserId(user.id);
          setSessionEmail(user.email ?? null);
          await loadHousehold(user.id);
        }
      } catch (e: any) {
        if (active) {
          Alert.alert('Error', e?.message ?? 'No se pudieron cargar tus datos.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void init();

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        const user = session?.user;

        setUserId(user?.id ?? null);
        setSessionEmail(user?.email ?? null);

        if (!user) {
          setHousehold(null);
          setTasks([]);
          setItems([]);
          setMembers([]);
        } else {
          setTimeout(() => {
            if (active) {
              void loadHousehold(user.id).catch((e: any) => {
                Alert.alert(
                  'Error al cargar el hogar',
                  e?.message ?? 'Inténtalo de nuevo.'
                );
              });
            }
          }, 0);
        }
      }
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [loadHousehold]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e: any) {
      Alert.alert('Ups, algo pasó', e?.message ?? 'Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const signIn = () =>
    run(async () => {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      const user = data.session?.user;
      if (!user) throw new Error('No se pudo recuperar la sesión. Inténtalo otra vez.');
      setUserId(user.id);
      setSessionEmail(user.email ?? email.trim());
      await loadHousehold(user.id);
    });

  const signUp = () =>
    run(async () => {
      if (!displayName.trim()) {
        throw new Error('Escribe tu nombre para mostrar.');
      }
      if (password.length < 6) {
        throw new Error('La contraseña debe tener al menos 6 caracteres.');
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { display_name: displayName.trim() },
        },
      });

      if (error) throw error;

      if (!data.session) {
        Alert.alert(
          'Revisa tu correo',
          'Confirma tu correo si Supabase te lo solicita y luego inicia sesión.'
        );
      }
    });

  const createFamily = () =>
    run(async () => {
      if (!familyName.trim()) {
        throw new Error('Escribe el nombre de la familia.');
      }

      const memberName = displayName.trim() || email.split('@')[0] || 'Integrante';
      const { error: metadataError } = await supabase.auth.updateUser({ data: { display_name: memberName } });
      if (metadataError) throw metadataError;
      const code = Math.random().toString(36).slice(2, 8).toUpperCase();
      const { data: householdId, error } = await supabase.rpc('create_household', {
        p_name: familyName.trim(), p_invite_code: code, p_display_name: memberName,
      });

      if (error) throw error;
      if (!userId) throw new Error('Vuelve a iniciar sesión.');
      if (!householdId) throw new Error('La familia se creó, pero Supabase no devolvió su identificador.');

      await loadHousehold(userId, householdId as string);

      Alert.alert(
        '¡Familia creada!',
        `Tu código familiar es ${code}. Compártelo con quienes quieras invitar.`
      );
    });

  const joinFamily = () =>
    run(async () => {
      if (!inviteCode.trim()) {
        throw new Error('Escribe el código familiar.');
      }

      const memberName = displayName.trim() || email.split('@')[0] || 'Integrante';
      const { error: metadataError } = await supabase.auth.updateUser({ data: { display_name: memberName } });
      if (metadataError) throw metadataError;
      const { data: householdId, error } = await supabase.rpc('join_household_by_code', {
        p_code: inviteCode.trim().toUpperCase(), p_display_name: memberName,
      });

      if (error) throw error;
      if (!userId) throw new Error('Vuelve a iniciar sesión.');
      if (!householdId) throw new Error('La unión se completó, pero Supabase no devolvió el identificador del hogar.');

      await loadHousehold(userId, householdId as string);

      Alert.alert('¡Listo!', 'Ya puedes ver el panel de tu hogar.');
    });

  const addTask = () =>
    run(async () => {
      if (!household || !userId) return;
      if (!taskTitle.trim()) {
        throw new Error('Escribe el nombre de la tarea.');
      }

      const { error } = await supabase.from('tasks').insert({
        household_id: household.id,
        title: taskTitle.trim(),
        created_by: userId,
        completed: false,
      });

      if (error) throw error;

      setTaskTitle('');
      await loadLists(household.id);
    });

  const toggleTask = (task: Task) =>
    run(async () => {
      if (!household) return;

      const { error } = await supabase
        .from('tasks')
        .update({ completed: !task.completed })
        .eq('id', task.id)
        .eq('household_id', household.id);

      if (error) throw error;
      await loadLists(household.id);
    });

  const addItem = () =>
    run(async () => {
      if (!household || !userId) return;
      if (!itemName.trim()) {
        throw new Error('Escribe el nombre del producto.');
      }

      const { error } = await supabase.from('shopping_items').insert({
        household_id: household.id,
        name: itemName.trim(),
        created_by: userId,
        completed: false,
      });

      if (error) throw error;

      setItemName('');
      await loadLists(household.id);
    });

  const toggleItem = (item: ShoppingItem) =>
    run(async () => {
      if (!household) return;

      const { error } = await supabase
        .from('shopping_items')
        .update({ completed: !item.completed })
        .eq('id', item.id)
        .eq('household_id', household.id);

      if (error) throw error;
      await loadLists(household.id);
    });

  const signOut = () =>
    run(async () => {
      setSettingsVisible(false);
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    });

  const leaveHousehold = () => {
    if (!household || !userId) return;
    if (household.owner_id === userId) {
      Alert.alert(
        t('Eres quien administra este hogar', 'You manage this household'),
        t('Antes de salir, transfiere la propiedad a otro integrante. Así el hogar y sus datos no quedan sin administrador.', 'Before leaving, transfer ownership to another member so the household and its data keep an administrator.')
      );
      return;
    }
    Alert.alert(
      t('¿Salir de este hogar?', 'Leave this household?'),
      t('Dejarás de ver sus tareas y lista de compras. Los demás integrantes y los datos del hogar no se eliminarán.', 'You will no longer see its tasks or shopping list. Other members and household data will not be deleted.'),
      [
        { text: t('Cancelar', 'Cancel'), style: 'cancel' },
        { text: t('Salir del hogar', 'Leave household'), style: 'destructive', onPress: () => {
          void run(async () => {
            const { error } = await supabase
              .from('household_members')
              .delete()
              .eq('household_id', household.id)
              .eq('user_id', userId);
            if (error) throw error;
            setHousehold(null);
            setTasks([]);
            setItems([]);
            setScreen('home');
            Alert.alert(t('Ya saliste del hogar', 'You left the household'), t('Tu cuenta sigue activa. Puedes crear otro hogar o unirte con un código.', 'Your account is still active. You can create another household or join with a code.'));
          });
        }}
      ]
    );
  };


  // Los contadores del panel se derivan directamente del estado actual para
  // que Inicio, Tareas y Compras siempre muestren los mismos datos.
  const completedTasks = tasks.filter((task) => task.completed === true).length;
  const pendingTasks = tasks.filter((task) => task.completed !== true);
  const progress = tasks.length ? Math.round((completedTasks / tasks.length) * 100) : 0;
  const assignedCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    members.forEach((member) => { counts[member.user_id] = 0; });
    tasks.forEach((task) => {
      if (!task.completed && task.assigned_to && counts[task.assigned_to] !== undefined) {
        counts[task.assigned_to] += 1;
      }
    });
    return counts;
  }, [tasks, members]);
  const unassignedTasks = pendingTasks.filter((task) => !task.assigned_to);

  // HogarBot combina carga actual, historial reciente y preferencias familiares.
  const suggestions: TaskSuggestion[] = useMemo(() => {
    if (!botSettings.enabled) return [];
    const virtualLoads = { ...assignedCounts };
    const historyCounts: Record<string, number> = {};
    const weeklyCounts: Record<string, number> = {};
    const virtualDailyLoads: Record<string, number> = {};
    const now = Date.now();
    const cutoff = now - botSettings.fairness_window_days * 86400000;
    botHistory.forEach((entry) => {
      const changedAt = new Date(entry.changed_at).getTime();
      if (entry.new_assignee && changedAt >= cutoff) {
        historyCounts[entry.new_assignee] = (historyCounts[entry.new_assignee] || 0) + 1;
      }
      if (entry.new_assignee && changedAt >= now - 7 * 86400000) {
        weeklyCounts[entry.new_assignee] = (weeklyCounts[entry.new_assignee] || 0) + 1;
      }
    });
    return unassignedTasks.map((task) => {
      const taskDate = task.due_date || new Date().toISOString().slice(0, 10);
      const taskDay = new Date(taskDate + 'T12:00:00').getDay();
      const title = task.title.toLowerCase();
      const ranked = members.map((member) => {
        const load = virtualLoads[member.user_id] || 0;
        const preference = memberPreferences[member.user_id] || DEFAULT_BOT_PREFERENCE;
        const weeklyAssignments = weeklyCounts[member.user_id] || 0;
        const rotationAssignments = historyCounts[member.user_id] || 0;
        const balanceScore = 100 / (1 + load);
        const rotationScore = 100 / (1 + rotationAssignments);
        const unavailable = !preference.available_days.includes(taskDay);
        const avoided = preference.avoided_keywords.some((word) => word && title.includes(word));
        const preferred = preference.preferred_keywords.some((word) => word && title.includes(word));
        const availabilityScore = unavailable || avoided ? 0 : preferred ? 100 : 75;
        const weeklyLimitPenalty = weeklyAssignments >= preference.max_tasks_per_week ? 0.25 : 1;
        const dayKey = member.user_id + ':' + taskDate;
        const sameDayLoad = tasks.filter((item) => !item.completed && item.assigned_to === member.user_id && item.due_date === taskDate).length + (virtualDailyLoads[dayKey] || 0);
        const dailyLimitPenalty = sameDayLoad >= botSettings.max_tasks_per_day ? 0.25 : 1;
        const score = (
          Number(botSettings.balance_weight) * balanceScore +
          Number(botSettings.rotation_weight) * rotationScore +
          Number(botSettings.availability_weight) * availabilityScore
        ) * weeklyLimitPenalty * dailyLimitPenalty;
        return { member, score, load, unavailable, avoided, preferred, weeklyAssignments };
      }).sort((a, b) => b.score - a.score || a.load - b.load);
      const best = ranked[0];
      if (!best) return null;
      virtualLoads[best.member.user_id] = (virtualLoads[best.member.user_id] || 0) + 1;
      const selectedDayKey = best.member.user_id + ':' + taskDate;
      virtualDailyLoads[selectedDayKey] = (virtualDailyLoads[selectedDayKey] || 0) + 1;
      return {
        task,
        member: best.member,
        score: Math.round(best.score),
        reason: best.unavailable || best.avoided
          ? 'La disponibilidad o las tareas que prefiere evitar reducen esta puntuación.'
          : best.preferred
            ? 'Coincide con una de sus preferencias y considera su carga e historial.'
            : 'Considera su carga actual y ' + best.weeklyAssignments + ' asignaciones recientes.',
      };
    }).filter((value): value is TaskSuggestion => value !== null);
  }, [assignedCounts, members, unassignedTasks, memberPreferences, botSettings, botHistory, tasks]);

  if (loading) {
    return (
      <SafeAreaView style={[[s.safe, darkMode && ds.safe], darkMode && ds.safe]}>
        <ExpoStatusBar style={darkMode ? 'light' : 'dark'} />
        <View style={[[s.loadingWrap, darkMode && ds.loadingWrap], darkMode && ds.loadingWrap]}>
          <View style={[[s.brandMark, darkMode && ds.brandMark], darkMode && ds.brandMark]}><Text style={[[s.brandMarkText, darkMode && ds.brandMarkText], darkMode && ds.brandMarkText]}>⌂</Text></View>
          <ActivityIndicator size="large" color="#247A58" />
          <Text style={[[s.helper, darkMode && ds.helper], darkMode && ds.helper]}>Preparando tu hogar...</Text>
        </View>
      </SafeAreaView>
    );
  }


  const BottomNav = () => (
    <View style={[[s.bottomNav, darkMode && ds.bottomNav], darkMode && ds.bottomNav]}>
      {([
        ['home', '⌂', t('Inicio', 'Home')],
        ['tasks', '✓', t('Tareas', 'Tasks')],
        ['shopping', '▤', t('Compras', 'Shopping')],
        ['profile', '⚙', t('Ajustes', 'Settings')],
      ] as const).map(([key, glyph, label]) => (
        <TouchableOpacity key={key} style={[[s.navItem, darkMode && ds.navItem], darkMode && ds.navItem]} onPress={() => key === 'profile' ? setSettingsVisible(true) : setScreen(key)}>
          <View style={[[s.navIconWrap, darkMode && ds.navIconWrap], screen === key && [s.navIconActive, darkMode && ds.navIconActive]]}>
            <Text style={[[s.navGlyph, darkMode && ds.navGlyph], screen === key && [s.navGlyphActive, darkMode && ds.navGlyphActive]]}>{glyph}</Text>
          </View>
          <Text style={[[s.navLabel, darkMode && ds.navLabel], screen === key && [s.navLabelActive, darkMode && ds.navLabelActive]]}>{label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={[[s.safe, darkMode && ds.safe], darkMode && ds.safe]}>
      <ExpoStatusBar style={darkMode ? 'light' : 'dark'} />
      <StatusBar barStyle={darkMode ? "light-content" : "dark-content"} backgroundColor={darkMode ? "#101A16" : "#F6F8F5"} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {!sessionEmail ? (
          <ScrollView contentContainerStyle={[s.authPage, darkMode && ds.authPage]} keyboardShouldPersistTaps="handled">
            <View style={[[s.authBrand, darkMode && ds.authBrand], darkMode && ds.authBrand]}>
              <View style={[[s.brandMark, darkMode && ds.brandMark], darkMode && ds.brandMark]}><Text style={[[s.brandMarkText, darkMode && ds.brandMarkText], darkMode && ds.brandMarkText]}>⌂</Text></View>
              <Text style={[[s.brand, darkMode && ds.brand], darkMode && ds.brand]}>Hogar Feliz</Text>
              <Text style={[[s.tagline, darkMode && ds.tagline], darkMode && ds.tagline]}>Una casa, un equipo.</Text>
            </View>
            <View style={[[s.authCard, darkMode && ds.authCard], darkMode && ds.authCard]}>
              <Text style={[[s.eyebrow, darkMode && ds.eyebrow], darkMode && ds.eyebrow]}>BIENVENIDO A CASA</Text>
              <Text style={[[s.authTitle, darkMode && ds.authTitle], darkMode && ds.authTitle]}>{mode === 'signup' ? 'Tu hogar empieza aquí.' : 'Qué bueno verte.'}</Text>
              <Text style={[[s.subtitle, darkMode && ds.subtitle], darkMode && ds.subtitle]}>{mode === 'signup' ? 'Crea tu cuenta y empieza a organizarte en equipo.' : 'Entra y pongamos todo en orden, juntos.'}</Text>
              {mode === 'signup' && <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder="Tu nombre" placeholderTextColor="#89948D" value={displayName} onChangeText={setDisplayName} />}
              <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder="Correo electrónico" placeholderTextColor="#89948D" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
              <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder="Contraseña (mínimo 6 caracteres)" placeholderTextColor="#89948D" secureTextEntry value={password} onChangeText={setPassword} />
              <TouchableOpacity style={[[s.primaryButton, darkMode && ds.primaryButton], darkMode && ds.primaryButton]} onPress={mode === 'signup' ? signUp : signIn} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={[[s.primaryButtonText, darkMode && ds.primaryButtonText], darkMode && ds.primaryButtonText]}>{mode === 'signup' ? 'Crear mi cuenta  →' : 'Iniciar sesión  →'}</Text>}
              </TouchableOpacity>
              {mode === 'signin' && biometricEnabled && <TouchableOpacity style={[[s.outlineButton, darkMode && ds.outlineButton], { marginTop: 12 }]} onPress={signInWithBiometrics} disabled={busy}><Text style={[[s.outlineButtonText, darkMode && ds.outlineButtonText], darkMode && ds.outlineButtonText]}>{t('Entrar con huella o rostro', 'Sign in with fingerprint or face')}</Text></TouchableOpacity>}
              <TouchableOpacity onPress={() => setMode(mode === 'signup' ? 'signin' : 'signup')} style={[[s.authLinkWrap, darkMode && ds.authLinkWrap], darkMode && ds.authLinkWrap]}>
                <Text style={[[s.link, darkMode && ds.link], darkMode && ds.link]}>{mode === 'signup' ? 'Ya tengo cuenta · Iniciar sesión' : '¿Primera vez? Crear una cuenta'}</Text>
              </TouchableOpacity>
            </View>
            <Text style={[[s.footer, darkMode && ds.footer], darkMode && ds.footer]}>HECHO PARA VIVIR MEJOR EN EQUIPO</Text>
          </ScrollView>
        ) : !household ? (
          <ScrollView contentContainerStyle={[s.setupPage, darkMode && ds.setupPage]} keyboardShouldPersistTaps="handled">
            <View style={[[s.setupTop, darkMode && ds.setupTop], darkMode && ds.setupTop]}>
              <View style={[[s.brandMark, darkMode && ds.brandMark], darkMode && ds.brandMark]}><Text style={[[s.brandMarkText, darkMode && ds.brandMarkText], darkMode && ds.brandMarkText]}>⌂</Text></View>
              <Text style={[[s.brand, darkMode && ds.brand], darkMode && ds.brand]}>Hogar Feliz</Text>
            </View>
            <View style={[[s.setupIntro, darkMode && ds.setupIntro], darkMode && ds.setupIntro]}>
              <Text style={[[s.eyebrow, darkMode && ds.eyebrow], darkMode && ds.eyebrow]}>UN NUEVO COMIENZO</Text>
              <Text style={[[s.authTitle, darkMode && ds.authTitle], darkMode && ds.authTitle]}>Armemos tu equipo.</Text>
              <Text style={[[s.subtitle, darkMode && ds.subtitle], darkMode && ds.subtitle]}>Crea el espacio de tu familia o únete con un código que te compartieron.</Text>
            </View>
            <View style={[[s.setupCard, darkMode && ds.setupCard], darkMode && ds.setupCard]}>
              <Text style={[[s.sectionTitle, darkMode && ds.sectionTitle], darkMode && ds.sectionTitle]}>Crear un hogar</Text>
              <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder="Tu nombre para mostrar" placeholderTextColor="#89948D" value={displayName} onChangeText={setDisplayName} />
              <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder="Nombre de la familia" placeholderTextColor="#89948D" value={familyName} onChangeText={setFamilyName} />
              <TouchableOpacity style={[[s.primaryButton, darkMode && ds.primaryButton], darkMode && ds.primaryButton]} onPress={createFamily} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={[[s.primaryButtonText, darkMode && ds.primaryButtonText], darkMode && ds.primaryButtonText]}>＋ Crear hogar</Text>}
              </TouchableOpacity>
            </View>
            <View style={[[s.joinCard, darkMode && ds.joinCard], darkMode && ds.joinCard]}>
              <Text style={[[s.sectionTitle, darkMode && ds.sectionTitle], darkMode && ds.sectionTitle]}>¿Ya tienes un código?</Text>
              <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder="Escribe el código familiar" placeholderTextColor="#89948D" autoCapitalize="characters" value={inviteCode} onChangeText={setInviteCode} />
              <TouchableOpacity style={[[s.outlineButton, darkMode && ds.outlineButton], darkMode && ds.outlineButton]} onPress={joinFamily} disabled={busy}>
                <Text style={[[s.outlineButtonText, darkMode && ds.outlineButtonText], darkMode && ds.outlineButtonText]}>Unirme a un hogar  →</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity onPress={signOut} style={[[s.authLinkWrap, darkMode && ds.authLinkWrap], darkMode && ds.authLinkWrap]}><Text style={[[s.link, darkMode && ds.link], darkMode && ds.link]}>Cerrar sesión</Text></TouchableOpacity>
          </ScrollView>
        ) : (
          <>
            <ScrollView style={[[s.mainScroll, darkMode && ds.mainScroll], darkMode && ds.mainScroll]} contentContainerStyle={[s.mainContent, darkMode && ds.mainContent]} keyboardShouldPersistTaps="handled">
              <View style={[[s.topBar, darkMode && ds.topBar], darkMode && ds.topBar]}>
                <View style={[[s.topBrand, darkMode && ds.topBrand], darkMode && ds.topBrand]}>
                  <View style={[[s.smallBrandMark, darkMode && ds.smallBrandMark], darkMode && ds.smallBrandMark]}><Text style={[[s.smallBrandMarkText, darkMode && ds.smallBrandMarkText], darkMode && ds.smallBrandMarkText]}>⌂</Text></View>
                  <View>
                    <Text style={[[s.topBrandName, darkMode && ds.topBrandName], darkMode && ds.topBrandName]}>Hogar Feliz</Text>
                    <Text style={[[s.topBrandCaption, darkMode && ds.topBrandCaption], darkMode && ds.topBrandCaption]}>TU ESPACIO EN EQUIPO</Text>
                  </View>
                </View>
                <TouchableOpacity style={[[s.avatarButton, darkMode && ds.avatarButton], darkMode && ds.avatarButton]} onPress={() => setSettingsVisible(true)} accessibilityRole="button" accessibilityLabel={t('Abrir ajustes', 'Open settings')}>
                  <Text style={[[s.avatarText, darkMode && ds.avatarText], darkMode && ds.avatarText]}>⚙</Text>
                </TouchableOpacity>
              </View>

              {screen === 'home' && (
                <>
                  <View style={[[s.welcomeBlock, darkMode && ds.welcomeBlock], darkMode && ds.welcomeBlock]}>
                    <Text style={[[s.dateEyebrow, darkMode && ds.dateEyebrow], darkMode && ds.dateEyebrow]}>{t('TU RESUMEN FAMILIAR', 'YOUR FAMILY DASHBOARD')}</Text>
                    <Text style={[[s.pageTitle, darkMode && ds.pageTitle], darkMode && ds.pageTitle]}>{t('¡Hola,', 'Hi,')} {displayName.trim() || t('equipo', 'there')}! 👋</Text>
                    <Text style={[[s.pageSubtitle, darkMode && ds.pageSubtitle], darkMode && ds.pageSubtitle]}>{t('Un poquito cada uno hace la diferencia.', 'A little help from everyone makes a difference.')}</Text>
                  </View>
                  <LinearGradient colors={['#087A55', '#38B98A', '#B2E8C8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[[s.heroCard, darkMode && ds.heroCard], darkMode && ds.heroCard]}>
                    <View style={[[s.heroTopRow, darkMode && ds.heroTopRow], darkMode && ds.heroTopRow]}>
                      <View>
                        <Text style={[[s.heroKicker, darkMode && ds.heroKicker], darkMode && ds.heroKicker]}>EL HOGAR DE HOY</Text>
                        <Text style={[[s.heroTitle, darkMode && ds.heroTitle], darkMode && ds.heroTitle]}>{household.name}</Text>
                      </View>
                      <View style={[[s.heroHomeIcon, darkMode && ds.heroHomeIcon], darkMode && ds.heroHomeIcon]}><Text style={[[s.heroHomeGlyph, darkMode && ds.heroHomeGlyph], darkMode && ds.heroHomeGlyph]}>⌂</Text></View>
                    </View>
                    <View style={[[s.progressHeading, darkMode && ds.progressHeading], darkMode && ds.progressHeading]}>
                      <Text style={[[s.progressTitle, darkMode && ds.progressTitle], darkMode && ds.progressTitle]}>Progreso de tareas</Text>
                      <Text style={[[s.progressPercent, darkMode && ds.progressPercent], darkMode && ds.progressPercent]}>{progress}%</Text>
                    </View>
                    <View style={[[s.progressTrack, darkMode && ds.progressTrack], darkMode && ds.progressTrack]}><View style={[[s.progressFill, darkMode && ds.progressFill], { width: progress + '%' }]} /></View>
                    <Text style={[[s.progressCaption, darkMode && ds.progressCaption], darkMode && ds.progressCaption]}>{completedTasks} de {tasks.length} tareas completadas</Text>
                  </LinearGradient>
                  <View style={[[s.statsRow, darkMode && ds.statsRow], darkMode && ds.statsRow]}>
                    <TouchableOpacity style={[[s.statCard, darkMode && ds.statCard], darkMode && ds.statCard]} onPress={() => setScreen('tasks')}>
                      <View style={[[s.statIcon, darkMode && ds.statIcon], { backgroundColor: '#E7F3EA' }]}><Text style={[[s.statGlyph, darkMode && ds.statGlyph], darkMode && ds.statGlyph]}>✓</Text></View>
                      <Text style={[[s.statNumber, darkMode && ds.statNumber], darkMode && ds.statNumber]}>{tasks.length - completedTasks}</Text>
                      <Text style={[[s.statLabel, darkMode && ds.statLabel], darkMode && ds.statLabel]}>Pendientes</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[[s.statCard, darkMode && ds.statCard], darkMode && ds.statCard]} onPress={() => setScreen('shopping')}>
                      <View style={[[s.statIcon, darkMode && ds.statIcon], { backgroundColor: '#FFF1DA' }]}><Text style={[[s.statGlyph, darkMode && ds.statGlyph], { color: '#B77920' }]}>▤</Text></View>
                      <Text style={[[s.statNumber, darkMode && ds.statNumber], darkMode && ds.statNumber]}>{items.filter((item) => !item.completed).length}</Text>
                      <Text style={[[s.statLabel, darkMode && ds.statLabel], darkMode && ds.statLabel]}>Por comprar</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={[[s.sectionHeader, darkMode && ds.sectionHeader], darkMode && ds.sectionHeader]}>
                    <View><Text style={[[s.sectionTitle, darkMode && ds.sectionTitle], darkMode && ds.sectionTitle]}>Lo que sigue</Text><Text style={[[s.sectionHint, darkMode && ds.sectionHint], darkMode && ds.sectionHint]}>Las tareas más recientes</Text></View>
                    <TouchableOpacity onPress={() => setScreen('tasks')}><Text style={[[s.seeAll, darkMode && ds.seeAll], darkMode && ds.seeAll]}>Ver todas  →</Text></TouchableOpacity>
                  </View>
                  {tasks.length === 0 ? (
                    <View style={[[s.emptyCard, darkMode && ds.emptyCard], darkMode && ds.emptyCard]}><Text style={[[s.emptyIcon, darkMode && ds.emptyIcon], darkMode && ds.emptyIcon]}>✦</Text><Text style={[[s.emptyTitle, darkMode && ds.emptyTitle], darkMode && ds.emptyTitle]}>Todo empieza con una tarea</Text><Text style={[[s.emptyText, darkMode && ds.emptyText], darkMode && ds.emptyText]}>Agrega la primera y organicen el día en familia.</Text><TouchableOpacity style={[[s.inlineAction, darkMode && ds.inlineAction], darkMode && ds.inlineAction]} onPress={() => setScreen('tasks')}><Text style={[[s.inlineActionText, darkMode && ds.inlineActionText], darkMode && ds.inlineActionText]}>Crear primera tarea  →</Text></TouchableOpacity></View>
                  ) : tasks.slice(0, 3).map((task) => (
                    <TouchableOpacity key={task.id} style={[[s.taskCard, darkMode && ds.taskCard], darkMode && ds.taskCard]} onPress={() => toggleTask(task)}>
                      <View style={[[s.taskCheck, darkMode && ds.taskCheck], task.completed && [s.taskCheckDone, darkMode && ds.taskCheckDone]]}><Text style={[[s.taskCheckText, darkMode && ds.taskCheckText], darkMode && ds.taskCheckText]}>{task.completed ? '✓' : ''}</Text></View>
                      <View style={[[s.taskCopy, darkMode && ds.taskCopy], darkMode && ds.taskCopy]}><Text style={[[s.taskName, darkMode && ds.taskName], task.completed && [s.taskNameDone, darkMode && ds.taskNameDone]]}>{task.title}</Text><Text style={[[s.taskMeta, darkMode && ds.taskMeta], darkMode && ds.taskMeta]}>{task.completed ? 'Completada' : 'Pendiente'}</Text></View>
                      <Text style={[[s.taskArrow, darkMode && ds.taskArrow], darkMode && ds.taskArrow]}>›</Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity style={[[s.botEntryCard, darkMode && ds.botEntryCard], darkMode && ds.botEntryCard]} onPress={() => setScreen('hogarbot')}>
                    <View style={[[s.botEntryIcon, darkMode && ds.botEntryIcon], darkMode && ds.botEntryIcon]}><Text style={[[s.botEntryGlyph, darkMode && ds.botEntryGlyph], darkMode && ds.botEntryGlyph]}>✦</Text></View>
                    <View style={[[s.taskCopy, darkMode && ds.taskCopy], darkMode && ds.taskCopy]}><Text style={[[s.botEntryTitle, darkMode && ds.botEntryTitle], darkMode && ds.botEntryTitle]}>Organiza con HogarBot</Text><Text style={[[s.taskMeta, darkMode && ds.taskMeta], darkMode && ds.taskMeta]}>Recibe sugerencias para repartir las tareas.</Text></View>
                    <Text style={[[s.taskArrow, darkMode && ds.taskArrow], darkMode && ds.taskArrow]}>›</Text>
                  </TouchableOpacity>
                  <View style={[[s.inviteStrip, darkMode && ds.inviteStrip], darkMode && ds.inviteStrip]}>
                    <View style={[[s.inviteCopy, darkMode && ds.inviteCopy], darkMode && ds.inviteCopy]}><Text style={[[s.inviteTitle, darkMode && ds.inviteTitle], darkMode && ds.inviteTitle]}>¿Falta alguien en el equipo?</Text><Text style={[[s.inviteSubtitle, darkMode && ds.inviteSubtitle], darkMode && ds.inviteSubtitle]}>Comparte el código familiar.</Text></View>
                    <TouchableOpacity style={[[s.inviteButton, darkMode && ds.inviteButton], darkMode && ds.inviteButton]} onPress={() => setScreen('profile')}><Text style={[[s.inviteButtonText, darkMode && ds.inviteButtonText], darkMode && ds.inviteButtonText]}>Ver código</Text></TouchableOpacity>
                  </View>
                </>
              )}

              {screen === 'tasks' && (
                <>
                  <LinearGradient colors={['#8B78E6', '#B7A7F4', '#E2D9FF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[[s.sectionBanner, darkMode && ds.sectionBanner], darkMode && ds.sectionBanner]}><Text style={[[s.heroKicker, darkMode && ds.heroKicker], darkMode && ds.heroKicker]}>ORGANIZACIÓN DEL HOGAR</Text><Text style={[[s.heroTitle, darkMode && ds.heroTitle], darkMode && ds.heroTitle]}>Tareas ✓</Text><Text style={[[s.bannerSubtitle, darkMode && ds.bannerSubtitle], darkMode && ds.bannerSubtitle]}>Cada pequeña ayuda cuenta.</Text></LinearGradient>
                  <View style={[[s.addCard, darkMode && ds.addCard], darkMode && ds.addCard]}><Text style={[[s.sectionTitle, darkMode && ds.sectionTitle], darkMode && ds.sectionTitle]}>Nueva tarea</Text><TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder="Ej. Lavar los platos" placeholderTextColor="#89948D" value={taskTitle} onChangeText={setTaskTitle} /><TouchableOpacity style={[[s.primaryButton, darkMode && ds.primaryButton], darkMode && ds.primaryButton]} onPress={addTask} disabled={busy}><Text style={[[s.primaryButtonText, darkMode && ds.primaryButtonText], darkMode && ds.primaryButtonText]}>＋ Añadir tarea</Text></TouchableOpacity></View>
                  <TouchableOpacity style={[[s.botEntryCard, darkMode && ds.botEntryCard], darkMode && ds.botEntryCard]} onPress={() => setScreen('hogarbot')}>
                    <View style={[[s.botEntryIcon, darkMode && ds.botEntryIcon], darkMode && ds.botEntryIcon]}><Text style={[[s.botEntryGlyph, darkMode && ds.botEntryGlyph], darkMode && ds.botEntryGlyph]}>✦</Text></View>
                    <View style={[[s.taskCopy, darkMode && ds.taskCopy], darkMode && ds.taskCopy]}><Text style={[[s.botEntryTitle, darkMode && ds.botEntryTitle], darkMode && ds.botEntryTitle]}>Pedir ayuda a HogarBot</Text><Text style={[[s.taskMeta, darkMode && ds.taskMeta], darkMode && ds.taskMeta]}>Revisar y distribuir tareas pendientes.</Text></View>
                    <Text style={[[s.taskArrow, darkMode && ds.taskArrow], darkMode && ds.taskArrow]}>›</Text>
                  </TouchableOpacity>
                  <View style={[[s.sectionHeader, darkMode && ds.sectionHeader], darkMode && ds.sectionHeader]}><View><Text style={[[s.sectionTitle, darkMode && ds.sectionTitle], darkMode && ds.sectionTitle]}>Todas las tareas</Text><Text style={[[s.sectionHint, darkMode && ds.sectionHint], darkMode && ds.sectionHint]}>{completedTasks} completadas · {tasks.length - completedTasks} pendientes</Text></View></View>
                  {tasks.length === 0 ? <View style={[[s.emptyCard, darkMode && ds.emptyCard], darkMode && ds.emptyCard]}><Text style={[[s.emptyIcon, darkMode && ds.emptyIcon], darkMode && ds.emptyIcon]}>✓</Text><Text style={[[s.emptyTitle, darkMode && ds.emptyTitle], darkMode && ds.emptyTitle]}>Todavía no hay tareas</Text><Text style={[[s.emptyText, darkMode && ds.emptyText], darkMode && ds.emptyText]}>Añade una arriba para empezar.</Text></View> : tasks.map((task) => <TouchableOpacity key={task.id} style={[[s.taskCard, darkMode && ds.taskCard], darkMode && ds.taskCard]} onPress={() => toggleTask(task)}><View style={[[s.taskCheck, darkMode && ds.taskCheck], task.completed && [s.taskCheckDone, darkMode && ds.taskCheckDone]]}><Text style={[[s.taskCheckText, darkMode && ds.taskCheckText], darkMode && ds.taskCheckText]}>{task.completed ? '✓' : ''}</Text></View><View style={[[s.taskCopy, darkMode && ds.taskCopy], darkMode && ds.taskCopy]}><Text style={[[s.taskName, darkMode && ds.taskName], task.completed && [s.taskNameDone, darkMode && ds.taskNameDone]]}>{task.title}</Text><Text style={[[s.taskMeta, darkMode && ds.taskMeta], darkMode && ds.taskMeta]}>{task.completed ? 'Completada' : 'Toca para marcar como hecha'}</Text></View><Text style={[[s.taskArrow, darkMode && ds.taskArrow], darkMode && ds.taskArrow]}>›</Text></TouchableOpacity>)}
                </>
              )}

              {screen === 'hogarbot' && (
                <>
                  <View style={[[s.welcomeBlock, darkMode && ds.welcomeBlock], darkMode && ds.welcomeBlock]}>
                    <Text style={[[s.dateEyebrow, darkMode && ds.dateEyebrow], darkMode && ds.dateEyebrow]}>ASISTENTE DE TAREAS · HOGARBOT 2.0</Text>
                    <Text style={[[s.pageTitle, darkMode && ds.pageTitle], darkMode && ds.pageTitle]}>HogarBot 🤖</Text>
                    <Text style={[[s.pageSubtitle, darkMode && ds.pageSubtitle], darkMode && ds.pageSubtitle]}>Propuestas orientativas para repartir tareas de forma más equilibrada.</Text>
                  </View>
                  <LinearGradient colors={['#6544B8', '#9474E8', '#C9B8FF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[[s.botHeroCard, darkMode && ds.botHeroCard], darkMode && ds.botHeroCard]}>
                    <Text style={[[s.botHeroTitle, darkMode && ds.botHeroTitle], darkMode && ds.botHeroTitle]}>Tu equipo, mejor organizado</Text>
                    <Text style={[[s.botHeroText, darkMode && ds.botHeroText], darkMode && ds.botHeroText]}>HogarBot combina equilibrio (50 %), rotación histórica (30 %) y disponibilidad/preferencias (20 %). Las propuestas son orientativas y solo se aplican cuando alguien acepta.</Text>
                  </LinearGradient>
                  <View style={[[s.settingsCard, darkMode && ds.settingsCard], darkMode && ds.settingsCard]}>
                    <Text style={[[s.settingsTitle, darkMode && ds.settingsTitle], darkMode && ds.settingsTitle]}>Mis preferencias</Text>
                    <Text style={[[s.sectionHint, darkMode && ds.sectionHint], darkMode && ds.sectionHint]}>Días disponibles: 0=domingo, 1=lunes ... 6=sábado.</Text>
                    <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} value={availableDaysInput} onChangeText={setAvailableDaysInput} placeholder="0,1,2,3,4,5,6" placeholderTextColor="#89948D" />
                    <Text style={[[s.settingsLabel, darkMode && ds.settingsLabel], darkMode && ds.settingsLabel]}>Tareas que prefiero (palabras separadas por coma)</Text>
                    <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} value={preferredKeywordsInput} onChangeText={setPreferredKeywordsInput} placeholder="cocina, ordenar, plantas" placeholderTextColor="#89948D" />
                    <Text style={[[s.settingsLabel, darkMode && ds.settingsLabel], darkMode && ds.settingsLabel]}>Tareas que prefiero evitar</Text>
                    <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} value={avoidedKeywordsInput} onChangeText={setAvoidedKeywordsInput} placeholder="baño, ventanas..." placeholderTextColor="#89948D" />
                    <Text style={[[s.settingsLabel, darkMode && ds.settingsLabel], darkMode && ds.settingsLabel]}>Máximo de tareas por semana</Text>
                    <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} value={maxTasksPerWeekInput} onChangeText={setMaxTasksPerWeekInput} keyboardType="number-pad" placeholder="7" placeholderTextColor="#89948D" />
                    <TouchableOpacity style={[[s.primaryButton, darkMode && ds.primaryButton], darkMode && ds.primaryButton]} onPress={saveBotPreferences} disabled={busy}><Text style={[[s.primaryButtonText, darkMode && ds.primaryButtonText], darkMode && ds.primaryButtonText]}>Guardar mis preferencias</Text></TouchableOpacity>
                  </View>
                  {isHouseholdAdmin && <View style={[[s.settingsCard, darkMode && ds.settingsCard], darkMode && ds.settingsCard]}>
                    <Text style={[[s.settingsTitle, darkMode && ds.settingsTitle], darkMode && ds.settingsTitle]}>Configuración del administrador</Text>
                    <Text style={[[s.sectionHint, darkMode && ds.sectionHint], darkMode && ds.sectionHint]}>Pesos del algoritmo: equilibrio 50 % · rotación 30 % · disponibilidad 20 %.</Text>
                    <Text style={[[s.settingsLabel, darkMode && ds.settingsLabel], darkMode && ds.settingsLabel]}>Máximo de tareas por día</Text>
                    <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} value={maxTasksPerDayInput} onChangeText={setMaxTasksPerDayInput} keyboardType="number-pad" placeholder="3" placeholderTextColor="#89948D" />
                    <Text style={[[s.settingsLabel, darkMode && ds.settingsLabel], darkMode && ds.settingsLabel]}>Días que se revisan para la rotación</Text>
                    <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} value={fairnessWindowInput} onChangeText={setFairnessWindowInput} keyboardType="number-pad" placeholder="14" placeholderTextColor="#89948D" />
                    <TouchableOpacity style={[[s.primaryButton, darkMode && ds.primaryButton], darkMode && ds.primaryButton]} onPress={saveBotSettings} disabled={busy}><Text style={[[s.primaryButtonText, darkMode && ds.primaryButtonText], darkMode && ds.primaryButtonText]}>Guardar configuración general</Text></TouchableOpacity>
                  </View>}
                  <View style={[[s.sectionHeader, darkMode && ds.sectionHeader], darkMode && ds.sectionHeader]}><View><Text style={[[s.sectionTitle, darkMode && ds.sectionTitle], darkMode && ds.sectionTitle]}>Propuestas de asignación</Text><Text style={[[s.sectionHint, darkMode && ds.sectionHint], darkMode && ds.sectionHint]}>{suggestions.length} tareas pendientes sin asignar · {members.length} integrantes</Text></View></View>
                  {members.length === 0 ? (
                    <View style={[[s.emptyCard, darkMode && ds.emptyCard], darkMode && ds.emptyCard]}><Text style={[[s.emptyTitle, darkMode && ds.emptyTitle], darkMode && ds.emptyTitle]}>No encontramos integrantes</Text><Text style={[[s.emptyText, darkMode && ds.emptyText], darkMode && ds.emptyText]}>Revisa que los miembros del hogar tengan su perfil creado.</Text></View>
                  ) : suggestions.length === 0 ? (
                    <View style={[[s.emptyCard, darkMode && ds.emptyCard], darkMode && ds.emptyCard]}><Text style={[[s.emptyIcon, darkMode && ds.emptyIcon], darkMode && ds.emptyIcon]}>✓</Text><Text style={[[s.emptyTitle, darkMode && ds.emptyTitle], darkMode && ds.emptyTitle]}>No hay propuestas por ahora</Text><Text style={[[s.emptyText, darkMode && ds.emptyText], darkMode && ds.emptyText]}>Agrega tareas sin asignar para que HogarBot pueda sugerir una distribución.</Text></View>
                  ) : suggestions.map((suggestion) => (
                    <View key={suggestion.task.id} style={[[s.botSuggestionCard, darkMode && ds.botSuggestionCard], darkMode && ds.botSuggestionCard]}>
                      <Text style={[[s.botTaskTitle, darkMode && ds.botTaskTitle], darkMode && ds.botTaskTitle]}>{suggestion.task.title}</Text>
                      <Text style={[[s.botSuggestionText, darkMode && ds.botSuggestionText], darkMode && ds.botSuggestionText]}>Sugerencia: {suggestion.member.display_name}</Text>
                      <Text style={[[s.sectionHint, darkMode && ds.sectionHint], darkMode && ds.sectionHint]}>{suggestion.reason} Puntuación orientativa: {suggestion.score}/100.</Text>
                      <TouchableOpacity style={[[s.primaryButton, darkMode && ds.primaryButton], darkMode && ds.primaryButton]} disabled={busy} onPress={() => run(async () => {
                        if (!household) return;
                        const { error } = await supabase.from('tasks').update({ assigned_to: suggestion.member.user_id }).eq('id', suggestion.task.id).eq('household_id', household.id).eq('completed', false).is('assigned_to', null);
                        if (error) throw error;
                        await loadLists(household.id);
                      })}><Text style={[[s.primaryButtonText, darkMode && ds.primaryButtonText], darkMode && ds.primaryButtonText]}>Aceptar asignación</Text></TouchableOpacity>
                    </View>
                  ))}
                  <View style={[[s.botNoteCard, darkMode && ds.botNoteCard], darkMode && ds.botNoteCard]}><Text style={[[s.botNoteTitle, darkMode && ds.botNoteTitle], darkMode && ds.botNoteTitle]}>Así funciona HogarBot 2.0</Text><Text style={[[s.botNoteText, darkMode && ds.botNoteText], darkMode && ds.botNoteText]}>Las preferencias se guardan por integrante; el administrador controla los límites generales. El historial empieza a contar desde esta actualización. HogarBot propone tareas pendientes sin responsable y nunca asigna nada sin confirmación.</Text></View>
                </>
              )}

              {screen === 'shopping' && (
                <>
                  <LinearGradient colors={['#168BA5', '#45C6D1', '#B5F0E8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[[s.sectionBanner, darkMode && ds.sectionBanner], darkMode && ds.sectionBanner]}><Text style={[[s.heroKicker, darkMode && ds.heroKicker], darkMode && ds.heroKicker]}>LISTA COMPARTIDA</Text><Text style={[[s.heroTitle, darkMode && ds.heroTitle], darkMode && ds.heroTitle]}>Compras ▤</Text><Text style={[[s.bannerSubtitle, darkMode && ds.bannerSubtitle], darkMode && ds.bannerSubtitle]}>Que no se quede nada por fuera.</Text></LinearGradient>
                  <View style={[[s.addCard, darkMode && ds.addCard], darkMode && ds.addCard]}><Text style={[[s.sectionTitle, darkMode && ds.sectionTitle], darkMode && ds.sectionTitle]}>Agregar producto</Text><TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder="Ej. Leche, arroz, huevos..." placeholderTextColor="#89948D" value={itemName} onChangeText={setItemName} /><TouchableOpacity style={[[s.primaryButton, darkMode && ds.primaryButton], darkMode && ds.primaryButton]} onPress={addItem} disabled={busy}><Text style={[[s.primaryButtonText, darkMode && ds.primaryButtonText], darkMode && ds.primaryButtonText]}>＋ Añadir a la lista</Text></TouchableOpacity></View>
                  <View style={[[s.sectionHeader, darkMode && ds.sectionHeader], darkMode && ds.sectionHeader]}><View><Text style={[[s.sectionTitle, darkMode && ds.sectionTitle], darkMode && ds.sectionTitle]}>Lista del hogar</Text><Text style={[[s.sectionHint, darkMode && ds.sectionHint], darkMode && ds.sectionHint]}>{items.filter((item) => !item.completed).length} por comprar · {items.filter((item) => item.completed).length} listos</Text></View></View>
                  {items.length === 0 ? <View style={[[s.emptyCard, darkMode && ds.emptyCard], darkMode && ds.emptyCard]}><Text style={[[s.emptyIcon, darkMode && ds.emptyIcon], darkMode && ds.emptyIcon]}>▤</Text><Text style={[[s.emptyTitle, darkMode && ds.emptyTitle], darkMode && ds.emptyTitle]}>Tu lista está vacía</Text><Text style={[[s.emptyText, darkMode && ds.emptyText], darkMode && ds.emptyText]}>Agrega lo que necesitan comprar.</Text></View> : items.map((item) => <TouchableOpacity key={item.id} style={[[s.taskCard, darkMode && ds.taskCard], darkMode && ds.taskCard]} onPress={() => toggleItem(item)}><View style={[[s.taskCheck, darkMode && ds.taskCheck], item.completed && [s.taskCheckDone, darkMode && ds.taskCheckDone]]}><Text style={[[s.taskCheckText, darkMode && ds.taskCheckText], darkMode && ds.taskCheckText]}>{item.completed ? '✓' : ''}</Text></View><View style={[[s.taskCopy, darkMode && ds.taskCopy], darkMode && ds.taskCopy]}><Text style={[[s.taskName, darkMode && ds.taskName], item.completed && [s.taskNameDone, darkMode && ds.taskNameDone]]}>{item.name}</Text><Text style={[[s.taskMeta, darkMode && ds.taskMeta], darkMode && ds.taskMeta]}>{item.completed ? 'Ya está en casa' : 'Pendiente de comprar'}</Text></View><Text style={[[s.taskArrow, darkMode && ds.taskArrow], darkMode && ds.taskArrow]}>›</Text></TouchableOpacity>)}
                </>
              )}

              <Text style={[[s.footer, darkMode && ds.footer], darkMode && ds.footer]}>HECHO PARA VIVIR MEJOR EN EQUIPO</Text>
            </ScrollView>
            <BottomNav />

            <Modal visible={settingsVisible} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setSettingsVisible(false)}>
              <Pressable style={[[s.modalBackdrop, darkMode && ds.modalBackdrop], darkMode && ds.modalBackdrop]} onPress={() => setSettingsVisible(false)}>
                <Pressable style={[[s.settingsModal, darkMode && ds.settingsModal], darkMode && ds.settingsModal]} onPress={() => {}}>
                  <View style={[[s.settingsModalHeader, darkMode && ds.settingsModalHeader], darkMode && ds.settingsModalHeader]}>
                    <View><Text style={[[s.settingsModalEyebrow, darkMode && ds.settingsModalEyebrow], darkMode && ds.settingsModalEyebrow]}>{t('PERSONALIZA TU ESPACIO', 'MAKE IT YOURS')}</Text><Text style={[[s.settingsModalTitle, darkMode && ds.settingsModalTitle], darkMode && ds.settingsModalTitle]}>{t('Ajustes', 'Settings')}</Text></View>
                    <TouchableOpacity style={[[s.settingsClose, darkMode && ds.settingsClose], darkMode && ds.settingsClose]} onPress={() => setSettingsVisible(false)} accessibilityRole="button" accessibilityLabel={t('Cerrar ajustes', 'Close settings')}><Text style={[[s.settingsCloseText, darkMode && ds.settingsCloseText], darkMode && ds.settingsCloseText]}>✕</Text></TouchableOpacity>
                  </View>
                  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[s.settingsModalContent, darkMode && ds.settingsModalContent]}>
                    <View style={[[s.settingsGroup, darkMode && ds.settingsGroup], darkMode && ds.settingsGroup]}>
                      <Text style={[[s.settingsGroupTitle, darkMode && ds.settingsGroupTitle], darkMode && ds.settingsGroupTitle]}>👤 {t('Cuenta', 'Account')}</Text>
                      <View style={[[s.settingsAccountRow, darkMode && ds.settingsAccountRow], darkMode && ds.settingsAccountRow]}>
                        <View style={[[s.settingsAccountAvatar, darkMode && ds.settingsAccountAvatar], darkMode && ds.settingsAccountAvatar]}><Text style={[[s.settingsAccountAvatarText, darkMode && ds.settingsAccountAvatarText], darkMode && ds.settingsAccountAvatarText]}>{(displayName || sessionEmail || 'H').charAt(0).toUpperCase()}</Text></View>
                        <View style={[[s.settingsAccountCopy, darkMode && ds.settingsAccountCopy], darkMode && ds.settingsAccountCopy]}><Text style={[[s.settingsAccountName, darkMode && ds.settingsAccountName], darkMode && ds.settingsAccountName]}>{displayName.trim() || t('Integrante del hogar', 'Household member')}</Text><Text style={[[s.settingsDescription, darkMode && ds.settingsDescription], darkMode && ds.settingsDescription]}>{sessionEmail}</Text></View>
                      </View>
                      <Text style={[[s.settingsDescription, darkMode && ds.settingsDescription], darkMode && ds.settingsDescription]}>{t('Mi hogar:', 'My household:')} {household.name}</Text>
                      <Text style={[[s.settingsDescription, darkMode && ds.settingsDescription], darkMode && ds.settingsDescription]}>{t('Código de invitación:', 'Invite code:')} {household.invite_code}</Text>
                      <Text style={[[s.settingsLabel, darkMode && ds.settingsLabel], darkMode && ds.settingsLabel]}>{t('Cambiar correo electrónico', 'Change email address')}</Text>
                      <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder={t('Nuevo correo electrónico', 'New email address')} placeholderTextColor={darkMode ? '#91A49A' : '#89948D'} autoCapitalize="none" keyboardType="email-address" value={newEmail} onChangeText={setNewEmail} />
                      <TouchableOpacity style={[[s.outlineButton, darkMode && ds.outlineButton], darkMode && ds.outlineButton]} onPress={changeEmail} disabled={busy}><Text style={[[s.outlineButtonText, darkMode && ds.outlineButtonText], darkMode && ds.outlineButtonText]}>{t('Actualizar correo', 'Update email')}</Text></TouchableOpacity>
                    </View>
                    <View style={[[s.settingsGroup, darkMode && ds.settingsGroup], darkMode && ds.settingsGroup]}>
                      <Text style={[[s.settingsGroupTitle, darkMode && ds.settingsGroupTitle], darkMode && ds.settingsGroupTitle]}>🎨 {t('Apariencia', 'Appearance')}</Text>
                      <View style={[[s.settingsToggleRow, darkMode && ds.settingsToggleRow], darkMode && ds.settingsToggleRow]}>
                        <View style={[[s.settingsToggleCopy, darkMode && ds.settingsToggleCopy], darkMode && ds.settingsToggleCopy]}><Text style={[[s.settingsRowTitle, darkMode && ds.settingsRowTitle], darkMode && ds.settingsRowTitle]}>{t('Modo oscuro', 'Dark mode')}</Text><Text style={[[s.settingsDescription, darkMode && ds.settingsDescription], darkMode && ds.settingsDescription]}>{t('Usa una interfaz más cómoda en ambientes con poca luz.', 'Use a darker interface in low-light environments.')}</Text></View>
                        <Switch value={darkMode} onValueChange={changeDarkMode} trackColor={{ false: '#CBD5CE', true: '#2E8B67' }} thumbColor={darkMode ? '#F7FFF9' : '#FFFFFF'} />
                      </View>
                    </View>
                    <View style={[[s.settingsGroup, darkMode && ds.settingsGroup], darkMode && ds.settingsGroup]}>
                      <Text style={[[s.settingsGroupTitle, darkMode && ds.settingsGroupTitle], darkMode && ds.settingsGroupTitle]}>🌐 {t('Idioma', 'Language')}</Text>
                      <Text style={[[s.settingsDescription, darkMode && ds.settingsDescription], darkMode && ds.settingsDescription]}>{t('Elige el idioma de la aplicación.', 'Choose the app language.')}</Text>
                      <View style={[[s.languageRow, darkMode && ds.languageRow], darkMode && ds.languageRow]}>
                        <TouchableOpacity style={[[s.languageButton, darkMode && ds.languageButton], language === 'es' && [s.languageButtonActive, darkMode && ds.languageButtonActive]]} onPress={() => changeLanguage('es')}><Text style={[[s.languageButtonText, darkMode && ds.languageButtonText], language === 'es' && [s.languageButtonTextActive, darkMode && ds.languageButtonTextActive]]}>Español</Text></TouchableOpacity>
                        <TouchableOpacity style={[[s.languageButton, darkMode && ds.languageButton], language === 'en' && [s.languageButtonActive, darkMode && ds.languageButtonActive]]} onPress={() => changeLanguage('en')}><Text style={[[s.languageButtonText, darkMode && ds.languageButtonText], language === 'en' && [s.languageButtonTextActive, darkMode && ds.languageButtonTextActive]]}>English</Text></TouchableOpacity>
                      </View>
                    </View>
                    <View style={[[s.settingsGroup, darkMode && ds.settingsGroup], darkMode && ds.settingsGroup]}>
                      <Text style={[[s.settingsGroupTitle, darkMode && ds.settingsGroupTitle], darkMode && ds.settingsGroupTitle]}>🔐 {t('Privacidad y seguridad', 'Privacy & security')}</Text>
                      {Platform.OS !== 'web' && <>
                        <Text style={[[s.settingsLabel, darkMode && ds.settingsLabel], darkMode && ds.settingsLabel]}>{t('Inicio de sesión biométrico', 'Biometric sign-in')}</Text>
                        {biometricEnabled ? <Text style={[[s.settingsDescription, darkMode && ds.settingsDescription], darkMode && ds.settingsDescription]}>{t('Activado en este dispositivo.', 'Enabled on this device.')}</Text> : <>
                          <Text style={[[s.settingsDescription, darkMode && ds.settingsDescription], darkMode && ds.settingsDescription]}>{t('Usa la huella o el rostro de Android para iniciar sesión.', 'Use your Android fingerprint or face recognition to sign in.')}</Text>
                          <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder={t('Contraseña actual para activar', 'Current password to enable')} placeholderTextColor={darkMode ? '#91A49A' : '#89948D'} secureTextEntry value={biometricPassword} onChangeText={setBiometricPassword} />
                        </>}
                        <TouchableOpacity style={[[s.outlineButton, darkMode && ds.outlineButton], biometricEnabled && [s.settingsDisableButton, darkMode && ds.settingsDisableButton]]} onPress={configureBiometrics} disabled={busy}><Text style={[[s.outlineButtonText, darkMode && ds.outlineButtonText], biometricEnabled && [s.settingsDisableText, darkMode && ds.settingsDisableText]]}>{biometricEnabled ? t('Desactivar biometría', 'Disable biometrics') : t('Activar huella o rostro', 'Enable fingerprint or face')}</Text></TouchableOpacity>
                      </>}
                      <Text style={[[s.settingsLabel, darkMode && ds.settingsLabel], darkMode && ds.settingsLabel]}>{t('Cambiar contraseña', 'Change password')}</Text>
                      <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder={t('Nueva contraseña (mínimo 8 caracteres)', 'New password (at least 8 characters)')} placeholderTextColor={darkMode ? '#91A49A' : '#89948D'} secureTextEntry value={newPassword} onChangeText={setNewPassword} />
                      <TextInput style={[[s.input, darkMode && ds.input], darkMode && ds.input]} placeholder={t('Confirmar nueva contraseña', 'Confirm new password')} placeholderTextColor={darkMode ? '#91A49A' : '#89948D'} secureTextEntry value={confirmPassword} onChangeText={setConfirmPassword} />
                      <TouchableOpacity style={[[s.primaryButton, darkMode && ds.primaryButton], darkMode && ds.primaryButton]} onPress={changePassword} disabled={busy}><Text style={[[s.primaryButtonText, darkMode && ds.primaryButtonText], darkMode && ds.primaryButtonText]}>{t('Guardar contraseña', 'Save password')}</Text></TouchableOpacity>
                    </View>
                    <View style={[[s.settingsGroup, darkMode && ds.settingsGroup], darkMode && ds.settingsGroup]}><Text style={[[s.settingsGroupTitle, darkMode && ds.settingsGroupTitle], darkMode && ds.settingsGroupTitle]}>ℹ️ {t('Acerca de', 'About')}</Text><Text style={[[s.settingsRowTitle, darkMode && ds.settingsRowTitle], darkMode && ds.settingsRowTitle]}>Hogar Feliz · 1.0.0</Text><Text style={[[s.settingsDescription, darkMode && ds.settingsDescription], darkMode && ds.settingsDescription]}>{t('Una casa, un equipo.', 'One home, one team.')}</Text></View>
                    <View style={[[s.settingsActions, darkMode && ds.settingsActions], darkMode && ds.settingsActions]}>
                      <TouchableOpacity style={[[s.leaveHouseholdButton, darkMode && ds.leaveHouseholdButton], darkMode && ds.leaveHouseholdButton]} onPress={leaveHousehold} disabled={busy}><Text style={[[s.leaveHouseholdText, darkMode && ds.leaveHouseholdText], darkMode && ds.leaveHouseholdText]}>{t('Salir del hogar', 'Leave household')}</Text></TouchableOpacity>
                      <TouchableOpacity style={[[s.logoutButton, darkMode && ds.logoutButton], darkMode && ds.logoutButton]} onPress={signOut} disabled={busy}><Text style={[[s.logoutText, darkMode && ds.logoutText], darkMode && ds.logoutText]}>{t('Cerrar sesión', 'Sign out')}</Text></TouchableOpacity>
                    </View>
                  </ScrollView>
                </Pressable>
              </Pressable>
            </Modal>
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F2F6F2' },
  sectionBanner: { borderRadius: 24, padding: 20, marginBottom: 18, overflow: 'hidden' },
  bannerSubtitle: { color: 'rgba(255,255,255,0.92)', fontSize: 13, lineHeight: 19, marginTop: 6 },
  loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 },
  brandMark: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#176B50', alignItems: 'center', justifyContent: 'center', shadowColor: '#174B38', shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 5 },
  brandMarkText: { color: '#fff', fontSize: 42, fontWeight: '800', marginTop: -6 },
  authPage: { flexGrow: 1, justifyContent: 'center', padding: 24, paddingTop: 48, paddingBottom: 36, width: '100%', maxWidth: 560, alignSelf: 'center' },
  authBrand: { alignItems: 'center', marginBottom: 32 },
  brand: { color: '#18372B', fontSize: 28, fontWeight: '900', letterSpacing: -0.8, marginTop: 14 },
  tagline: { color: '#7B8B80', fontSize: 14, marginTop: 5 },
  authCard: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 24, borderWidth: 1, borderColor: '#E5ECE5', shadowColor: '#244B37', shadowOpacity: 0.08, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  eyebrow: { color: '#247A58', fontSize: 10, fontWeight: '900', letterSpacing: 1.8, marginBottom: 12 },
  authTitle: { color: '#18372B', fontSize: 31, lineHeight: 37, fontWeight: '900', letterSpacing: -1 },
  subtitle: { color: '#7B8B80', fontSize: 14, lineHeight: 21, marginTop: 9, marginBottom: 22 },
  input: { backgroundColor: '#F7FAF7', borderColor: '#E1EAE1', borderWidth: 1, borderRadius: 16, paddingHorizontal: 17, paddingVertical: 16, color: '#18372B', fontSize: 14, marginBottom: 12 },
  primaryButton: { backgroundColor: '#176B50', borderRadius: 17, minHeight: 56, alignItems: 'center', justifyContent: 'center', marginTop: 5, shadowColor: '#176B50', shadowOpacity: 0.2, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  authLinkWrap: { alignItems: 'center', paddingVertical: 18 },
  link: { color: '#247A58', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  footer: { color: '#9AA79D', fontSize: 9, fontWeight: '800', letterSpacing: 1.5, textAlign: 'center', marginTop: 28, marginBottom: 8 },
  setupPage: { flexGrow: 1, padding: 22, paddingTop: 38, paddingBottom: 28, width: '100%', maxWidth: 680, alignSelf: 'center' },
  setupTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 34 },
  setupIntro: { marginBottom: 20 },
  setupCard: { backgroundColor: '#FFFFFF', borderRadius: 23, padding: 20, borderWidth: 1, borderColor: '#E8EDE7', marginBottom: 14 },
  joinCard: { backgroundColor: '#EDF4ED', borderRadius: 23, padding: 20 },
  sectionTitle: { color: '#18372B', fontSize: 18, fontWeight: '900', letterSpacing: -0.3, marginBottom: 7 },
  outlineButton: { borderWidth: 1.5, borderColor: '#247A58', borderRadius: 15, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  outlineButtonText: { color: '#247A58', fontSize: 14, fontWeight: '800' },
  mainScroll: { flex: 1 },
  mainContent: { paddingHorizontal: 21, paddingTop: 20, paddingBottom: 28, width: '100%', maxWidth: 960, alignSelf: 'center' },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32, paddingBottom: 13, borderBottomWidth: 1, borderBottomColor: '#E6EDE6' },
  topBrand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  smallBrandMark: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#176B50', alignItems: 'center', justifyContent: 'center', shadowColor: '#174B38', shadowOpacity: 0.15, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  smallBrandMarkText: { color: '#fff', fontSize: 27, fontWeight: '800', marginTop: -4 },
  topBrandName: { color: '#18372B', fontSize: 17, fontWeight: '900' },
  topBrandCaption: { color: '#94A198', fontSize: 8, fontWeight: '900', letterSpacing: 1.2, marginTop: 2 },
  avatarButton: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#DDECE0', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#247A58', fontSize: 17, fontWeight: '900' },
  welcomeBlock: { marginBottom: 21 },
  dateEyebrow: { color: '#8B9A8F', fontSize: 10, fontWeight: '900', letterSpacing: 1.5, marginBottom: 8 },
  pageTitle: { color: '#18372B', fontSize: 30, fontWeight: '900', letterSpacing: -1 },
  pageSubtitle: { color: '#819087', fontSize: 14, marginTop: 6 },
  heroCard: { borderRadius: 27, padding: 22, marginBottom: 16, shadowColor: '#174B38', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 9 }, elevation: 5 },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 25 },
  heroKicker: { color: '#D1E5D5', fontSize: 9, fontWeight: '900', letterSpacing: 1.5, marginBottom: 7 },
  heroTitle: { color: '#FFFFFF', fontSize: 23, fontWeight: '900', letterSpacing: -0.5 },
  heroHomeIcon: { width: 48, height: 48, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  heroHomeGlyph: { color: '#FFFFFF', fontSize: 30, marginTop: -5 },
  progressHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  progressTitle: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  progressPercent: { color: '#FFFFFF', fontSize: 19, fontWeight: '900' },
  progressTrack: { height: 8, backgroundColor: 'rgba(255,255,255,0.22)', borderRadius: 10, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: '#D7F0C8', borderRadius: 10 },
  progressCaption: { color: '#D1E5D5', fontSize: 11, marginTop: 9 },
  statsRow: { flexDirection: 'row', gap: 12, marginBottom: 27 },
  statCard: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 22, padding: 17, borderWidth: 1, borderColor: '#E7EEE7', shadowColor: '#244B37', shadowOpacity: 0.06, shadowRadius: 13, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  statIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  statGlyph: { color: '#247A58', fontSize: 18, fontWeight: '900' },
  statNumber: { color: '#18372B', fontSize: 25, fontWeight: '900' },
  statLabel: { color: '#87948B', fontSize: 11, marginTop: 2 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 13, marginTop: 3 },
  sectionHint: { color: '#8B9990', fontSize: 11, marginTop: 3, lineHeight: 16 },
  seeAll: { color: '#247A58', fontSize: 11, fontWeight: '900' },
  emptyCard: { backgroundColor: '#FFFFFF', borderRadius: 21, padding: 23, alignItems: 'center', borderWidth: 1, borderColor: '#E9EEE7' },
  emptyIcon: { color: '#247A58', fontSize: 28, marginBottom: 10 },
  emptyTitle: { color: '#18372B', fontSize: 15, fontWeight: '900', textAlign: 'center' },
  emptyText: { color: '#89968D', fontSize: 12, textAlign: 'center', lineHeight: 18, marginTop: 6 },
  inlineAction: { paddingVertical: 12 },
  inlineActionText: { color: '#247A58', fontSize: 12, fontWeight: '900' },
  taskCard: { backgroundColor: '#FFFFFF', borderRadius: 19, padding: 16, flexDirection: 'row', alignItems: 'center', marginBottom: 10, borderWidth: 1, borderColor: '#E7EEE7', shadowColor: '#244B37', shadowOpacity: 0.045, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  taskCheck: { width: 25, height: 25, borderRadius: 9, borderWidth: 1.5, borderColor: '#B8C9BB', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  taskCheckDone: { backgroundColor: '#247A58', borderColor: '#247A58' },
  taskCheckText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  taskCopy: { flex: 1 },
  taskName: { color: '#253B30', fontSize: 13, fontWeight: '800' },
  taskNameDone: { color: '#9AA69D', textDecorationLine: 'line-through' },
  taskMeta: { color: '#9AA69D', fontSize: 10, marginTop: 4 },
  taskArrow: { color: '#A9B5AC', fontSize: 24, marginLeft: 8 },
  inviteStrip: { backgroundColor: '#EAF2E9', borderRadius: 19, padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 17 },
  inviteCopy: { flex: 1, paddingRight: 8 },
  inviteTitle: { color: '#234333', fontSize: 12, fontWeight: '900' },
  inviteSubtitle: { color: '#819087', fontSize: 10, marginTop: 4 },
  inviteButton: { backgroundColor: '#FFFFFF', paddingHorizontal: 13, paddingVertical: 10, borderRadius: 12 },
  inviteButtonText: { color: '#247A58', fontSize: 10, fontWeight: '900' },
  botEntryCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 15, flexDirection: 'row', alignItems: 'center', marginBottom: 16, borderWidth: 1, borderColor: '#DCE9DE' },
  botEntryIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#E6F1E7', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  botEntryGlyph: { color: '#247A58', fontSize: 22, fontWeight: '900' },
  botEntryTitle: { color: '#18372B', fontSize: 13, fontWeight: '900' },
  botHeroCard: { borderRadius: 22, padding: 19, marginBottom: 22 },
  botHeroTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '900', marginBottom: 7 },
  botHeroText: { color: 'rgba(255,255,255,0.92)', fontSize: 12, lineHeight: 19 },
  botSuggestionCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 17, borderWidth: 1, borderColor: '#E9EEE7', marginBottom: 11 },
  botTaskTitle: { color: '#18372B', fontSize: 15, fontWeight: '900', marginBottom: 8 },
  botSuggestionText: { color: '#247A58', fontSize: 14, fontWeight: '800', marginBottom: 5 },
  botNoteCard: { backgroundColor: '#F0F3EF', borderRadius: 17, padding: 16, marginTop: 10 },
  botNoteTitle: { color: '#52675A', fontSize: 12, fontWeight: '900', marginBottom: 6 },
  botNoteText: { color: '#7B8B80', fontSize: 11, lineHeight: 17 },
  addCard: { backgroundColor: '#FFFFFF', borderRadius: 22, padding: 18, borderWidth: 1, borderColor: '#E9EEE7', marginBottom: 24 },
  profileCard: { backgroundColor: '#FFFFFF', borderRadius: 23, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: '#E9EEE7', marginBottom: 14 },
  profileAvatar: { width: 66, height: 66, borderRadius: 23, backgroundColor: '#DDECE0', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  profileAvatarText: { color: '#247A58', fontSize: 27, fontWeight: '900' },
  profileName: { color: '#18372B', fontSize: 18, fontWeight: '900' },
  profileEmail: { color: '#89968D', fontSize: 12, marginTop: 5 },
  codeProfileCard: { borderRadius: 22, padding: 21, alignItems: 'center', marginBottom: 14 },
  codeProfile: { color: '#FFFFFF', fontSize: 30, fontWeight: '900', letterSpacing: 4, marginVertical: 7 },
  profileInfo: { backgroundColor: '#FFFFFF', borderRadius: 17, padding: 17, borderWidth: 1, borderColor: '#E9EEE7' },
  profileInfoLabel: { color: '#95A198', fontSize: 9, fontWeight: '900', letterSpacing: 1.3, marginBottom: 7 },
  profileInfoValue: { color: '#18372B', fontSize: 15, fontWeight: '800' },
  settingsCard: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 18, borderWidth: 1, borderColor: '#E9EEE7', marginTop: 14 },
  settingsTitle: { color: '#18372B', fontSize: 18, fontWeight: '900', marginBottom: 17 },
  settingsLabel: { color: '#52675A', fontSize: 12, fontWeight: '800', marginBottom: 9, marginTop: 5 },
  languageRow: { flexDirection: 'row', gap: 10, marginBottom: 17 },
  languageButton: { flex: 1, borderWidth: 1, borderColor: '#DCE6DC', borderRadius: 13, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F9F6' },
  languageButtonActive: { backgroundColor: '#E6F1E7', borderColor: '#247A58' },
  languageButtonText: { color: '#7B8B80', fontSize: 13, fontWeight: '800' },
  languageButtonTextActive: { color: '#247A58' },
  leaveHouseholdButton: { minHeight: 52, borderRadius: 15, borderWidth: 1, borderColor: '#E5CFCB', alignItems: 'center', justifyContent: 'center', marginTop: 17, backgroundColor: '#FFF9F8' },
  leaveHouseholdText: { color: '#B65D50', fontSize: 13, fontWeight: '900' },
  logoutButton: { minHeight: 52, borderRadius: 15, borderWidth: 1, borderColor: '#E5CFCB', alignItems: 'center', justifyContent: 'center', marginTop: 17, backgroundColor: '#FFF9F8' },
  logoutText: { color: '#B65D50', fontSize: 13, fontWeight: '900' },
  bottomNav: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E5ECE5', paddingTop: 11, paddingBottom: Platform.OS === 'ios' ? 18 : 10, paddingHorizontal: 8, shadowColor: '#18372B', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: -4 }, elevation: 8 },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  navIconWrap: { width: 34, height: 29, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  navIconActive: { backgroundColor: '#E6F1E7' },
  navGlyph: { color: '#9AA79D', fontSize: 20, fontWeight: '800' },
  navGlyphActive: { color: '#247A58' },
  navLabel: { color: '#9AA79D', fontSize: 9, fontWeight: '700' },
  navLabelActive: { color: '#247A58', fontWeight: '900' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(10, 20, 15, 0.62)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  settingsModal: { width: '100%', maxWidth: 560, maxHeight: '88%', backgroundColor: '#F7FAF7', borderRadius: 26, padding: 19, borderWidth: 1, borderColor: '#E2EAE2', shadowColor: '#000000', shadowOpacity: 0.22, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 14 },
  settingsModalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, paddingBottom: 13, borderBottomWidth: 1, borderBottomColor: '#E3EBE3' },
  settingsModalEyebrow: { color: '#789184', fontSize: 9, fontWeight: '900', letterSpacing: 1.4, marginBottom: 5 },
  settingsModalTitle: { color: '#18372B', fontSize: 26, fontWeight: '900', letterSpacing: -0.7 },
  settingsClose: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#EAF1EA', alignItems: 'center', justifyContent: 'center' },
  settingsCloseText: { color: '#466252', fontSize: 17, fontWeight: '800' },
  settingsModalContent: { paddingBottom: 8, gap: 12 },
  settingsGroup: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 15, borderWidth: 1, borderColor: '#E6EDE6' },
  settingsGroupTitle: { color: '#18372B', fontSize: 14, fontWeight: '900', marginBottom: 13 },
  settingsAccountRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  settingsAccountAvatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#DDECE0', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  settingsAccountAvatarText: { color: '#247A58', fontSize: 17, fontWeight: '900' },
  settingsAccountCopy: { flex: 1 },
  settingsAccountName: { color: '#18372B', fontSize: 14, fontWeight: '900' },
  settingsDescription: { color: '#829087', fontSize: 11, lineHeight: 17, marginTop: 3 },
  settingsToggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 },
  settingsToggleCopy: { flex: 1 },
  settingsRowTitle: { color: '#254333', fontSize: 13, fontWeight: '800' },
  settingsActions: { paddingBottom: 8 },
  settingsDisableButton: { borderColor: '#E5CFCB', backgroundColor: '#FFF9F8' },
  settingsDisableText: { color: '#B65D50' },

});

const ds = StyleSheet.create({
  safe:{backgroundColor:'#101A16'}, authPage:{backgroundColor:'#101A16'}, authCard:{backgroundColor:'#1A2921',borderColor:'#304238'},
  brand:{color:'#E7F1E9'}, tagline:{color:'#A7B8AD'}, authTitle:{color:'#E7F1E9'}, subtitle:{color:'#A7B8AD'},
  input:{backgroundColor:'#17251D',borderColor:'#35483B',color:'#E7F1E9'}, setupPage:{backgroundColor:'#101A16'},
  setupCard:{backgroundColor:'#1A2921',borderColor:'#304238'}, joinCard:{backgroundColor:'#20352A'}, sectionTitle:{color:'#E7F1E9'},
  mainContent:{backgroundColor:'#101A16'}, topBar:{borderBottomColor:'#2C3D32'}, topBrandName:{color:'#E7F1E9'},
  topBrandCaption:{color:'#A0B2A6'}, avatarButton:{backgroundColor:'#244333'}, avatarText:{color:'#D6F0DD'},
  dateEyebrow:{color:'#A0B2A6'}, pageTitle:{color:'#E7F1E9'}, pageSubtitle:{color:'#A7B8AD'},
  statCard:{backgroundColor:'#1A2921',borderColor:'#304238'}, statNumber:{color:'#E7F1E9'}, statLabel:{color:'#A7B8AD'},
  sectionHint:{color:'#A7B8AD'}, emptyCard:{backgroundColor:'#1A2921',borderColor:'#304238'}, emptyTitle:{color:'#E7F1E9'},
  emptyText:{color:'#A7B8AD'}, taskCard:{backgroundColor:'#1A2921',borderColor:'#304238'}, taskName:{color:'#E7F1E9'},
  taskNameDone:{color:'#84968A'}, taskMeta:{color:'#A0B2A6'}, inviteStrip:{backgroundColor:'#20352A'},
  inviteTitle:{color:'#E7F1E9'}, inviteSubtitle:{color:'#A7B8AD'}, botEntryCard:{backgroundColor:'#1A2921',borderColor:'#304238'},
  botEntryIcon:{backgroundColor:'#284334'}, botEntryTitle:{color:'#E7F1E9'}, botNoteCard:{backgroundColor:'#20352A'},
  botNoteTitle:{color:'#D0DED4'}, botNoteText:{color:'#A7B8AD'}, addCard:{backgroundColor:'#1A2921',borderColor:'#304238'},
  profileCard:{backgroundColor:'#1A2921',borderColor:'#304238'}, profileAvatar:{backgroundColor:'#244333'},
  profileAvatarText:{color:'#D6F0DD'}, profileName:{color:'#E7F1E9'}, profileEmail:{color:'#A7B8AD'},
  profileInfo:{backgroundColor:'#1A2921',borderColor:'#304238'}, profileInfoLabel:{color:'#A0B2A6'},
  profileInfoValue:{color:'#E7F1E9'}, settingsCard:{backgroundColor:'#1A2921',borderColor:'#304238'},
  settingsTitle:{color:'#E7F1E9'}, settingsLabel:{color:'#D0DED4'}, languageButton:{backgroundColor:'#17251D',borderColor:'#35483B'},
  languageButtonActive:{backgroundColor:'#244333',borderColor:'#4AA77B'}, languageButtonText:{color:'#A7B8AD'},
  languageButtonTextActive:{color:'#D6F0DD'}, bottomNav:{backgroundColor:'#17251D',borderTopColor:'#2C3D32'},
  navIconActive:{backgroundColor:'#244333'}, navGlyph:{color:'#A0B2A6'}, navGlyphActive:{color:'#D6F0DD'},
  navLabel:{color:'#A0B2A6'}, navLabelActive:{color:'#D6F0DD'}, footer:{color:'#84968A'},
  settingsModal:{backgroundColor:'#17251D',borderColor:'#35483B'}, settingsModalHeader:{borderBottomColor:'#35483B'},
  settingsModalEyebrow:{color:'#A0B2A6'}, settingsModalTitle:{color:'#E7F1E9'}, settingsClose:{backgroundColor:'#294334'},
  settingsCloseText:{color:'#E7F1E9'}, settingsGroup:{backgroundColor:'#1D2D24',borderColor:'#35483B'},
  settingsGroupTitle:{color:'#E7F1E9'}, settingsAccountAvatar:{backgroundColor:'#294334'},
  settingsAccountAvatarText:{color:'#D6F0DD'}, settingsAccountName:{color:'#E7F1E9'},
  settingsDescription:{color:'#A7B8AD'}, settingsRowTitle:{color:'#D6F0DD'},
  settingsDisableButton:{borderColor:'#69443F',backgroundColor:'#332522'}, settingsDisableText:{color:'#F0B3A8'},
});
