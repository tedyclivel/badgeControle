export function lireCsv(text:string){
  const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
  const delimiter=text.split(/\r?\n/)[0].includes(';')?';':',';
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else if(quoted||cell==='')quoted=!quoted;else throw Error('CSV invalide')}
    else if(!quoted&&c===delimiter){row.push(cell.trim());cell=''}
    else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell=''}
    else cell+=c}
  if(quoted)throw Error('CSV incomplet');row.push(cell.trim());if(row.some(Boolean))rows.push(row);
  const header=rows.shift()?.map(x=>x.replace(/^\uFEFF/,'').toLowerCase());
  const hasReference=header?.join(',')==='reference,nom,classe'||header?.join(',')==='matricule,nom,classe';
  const withoutReference=header?.join(',')==='nom,classe';
  if((!hasReference&&!withoutReference)||!rows.length||rows.length>100||rows.some(r=>r.length!==(hasReference?3:2)))throw Error('Format attendu : matricule, nom, classe ou nom, classe (100 lignes maximum)');
  return rows.map(r=>hasReference?{reference:r[0],nom:r[1],classe:r[2]}:{reference:'',nom:r[0],classe:r[1]})
}
