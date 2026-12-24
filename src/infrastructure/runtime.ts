import { Capacitor } from '@capacitor/core';
import { db as webDB } from './db';
import { NativeMoneyDB } from './native-sqlite';
export const isNative = Capacitor.isNativePlatform();
export const db = isNative ? new NativeMoneyDB() : webDB;
