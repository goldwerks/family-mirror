import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';

// Private application data never lives in the code/public directory.
export class Storage {
  constructor(directory) {
    this.directory=directory||path.join(process.platform==='win32'?(process.env.LOCALAPPDATA||os.homedir()):(process.env.XDG_DATA_HOME||path.join(os.homedir(),'.local','share')),'FamilyMirror');
    fs.mkdirSync(this.directory,{recursive:true,mode:0o700});
    if(process.platform==='win32') {
      const user=execFileSync('whoami.exe',[],{encoding:'utf8',windowsHide:true}).trim();
      execFileSync('icacls.exe',[this.directory,'/inheritance:r','/grant:r',`${user}:(OI)(CI)F`],{stdio:'pipe',windowsHide:true});
    } else fs.chmodSync(this.directory,0o700);
  }
  read(name,fallback,secret=false) {
    const file=path.join(this.directory,name);
    if(!fs.existsSync(file))return structuredClone(fallback);
    let data=fs.readFileSync(file,'utf8');
    if(secret&&process.platform==='win32')data=this.dpapi(data,false);
    return JSON.parse(data);
  }
  write(name,value,secret=false) {
    let data=JSON.stringify(value,null,2);
    if(secret&&process.platform==='win32')data=this.dpapi(data,true);
    const target=path.join(this.directory,name),temp=target+'.tmp';
    fs.writeFileSync(temp,data,{mode:0o600});fs.renameSync(temp,target);
    if(process.platform!=='win32')fs.chmodSync(target,0o600);
  }
  dpapi(input,encrypt) {
    const prefix="$ErrorActionPreference='Stop'; [Console]::InputEncoding=New-Object System.Text.UTF8Encoding($false); [Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false); [void][System.Reflection.Assembly]::LoadWithPartialName('System.Security'); $v=[Console]::In.ReadToEnd(); ";
    const script=prefix+(encrypt
      ? '[Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($v),$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)))'
      : '[Console]::Out.Write([Text.Encoding]::UTF8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($v),$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)))');
    return execFileSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{input,encoding:'utf8',windowsHide:true,maxBuffer:4*1024*1024});
  }
}
