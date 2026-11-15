import React, { createContext, useContext, useEffect, useState } from 'react';
import type { User, UserRole } from '../types';
import { authService } from '../services/api';

interface AuthContextType { user:User|null; isAuthenticated:boolean; isLoading:boolean; login:(email:string,password:string)=>Promise<void>; register:(name:string,email:string,password:string,role:UserRole)=>Promise<void>; refreshUser:()=>Promise<User>; logout:()=>void; }
const AuthContext=createContext<AuthContextType|undefined>(undefined);
const TOKEN_KEY='ems_auth_token';
export const AuthProvider:React.FC<{children:React.ReactNode}>=({children})=>{
  const [user,setUser]=useState<User|null>(null);
  const [isLoading,setIsLoading]=useState(true);
  useEffect(()=>{if(!localStorage.getItem(TOKEN_KEY)){setIsLoading(false);return;}authService.me().then(setUser).catch(()=>{localStorage.removeItem(TOKEN_KEY);setUser(null);}).finally(()=>setIsLoading(false));},[]);
  const login=async(email:string,password:string)=>{const result=await authService.login(email,password);localStorage.setItem(TOKEN_KEY,result.token);setUser(result.user);};
  const register=async(name:string,email:string,password:string,role:UserRole)=>{const result=await authService.register(name,email,password,role);localStorage.setItem(TOKEN_KEY,result.token);setUser(result.user);};
  const logout=()=>{localStorage.removeItem(TOKEN_KEY);setUser(null);};
  const refreshUser=async()=>{const next=await authService.me();setUser(next);return next;};
  return <AuthContext.Provider value={{user,isAuthenticated:!!user,isLoading,login,register,refreshUser,logout}}>{children}</AuthContext.Provider>;
};
export const useAuth=()=>{const context=useContext(AuthContext);if(!context)throw new Error('useAuth must be used within an AuthProvider');return context;};
