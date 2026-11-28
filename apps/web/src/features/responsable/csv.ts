export function lireCsv(text:string){
  const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
  const delimiter=text.split(/\r?\n/)[0].includes(';')?';':',';
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else if(quoted||cell==='')quoted=!quoted;else throw Error('CSV invalide')}
    else if(!quoted&&c===delimiter){row.push(cell.trim());cell=''}
    else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell=''}
    else cell+=c}
  if(quoted)throw Error('CSV incomplet');row.push(cell.trim());if(row.some(Boolean))rows.push(row);
  const header=rows.shift()?.map(x=>x.replace(/^\uFEFF/,'').toLowerCase());
  if(header?.join(',')!=='reference,nom,classe'||!rows.length||rows.length>100||rows.some(r=>r.length!==3))throw Error('Format attendu : reference, nom, classe (100 lignes maximum)');
  return rows.map(([reference,nom,classe])=>({reference,nom,classe}))
}
