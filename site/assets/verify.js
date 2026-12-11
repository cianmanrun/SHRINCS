/* Reproduce the recorded SHRINCSnet reference using the explorer fee and weight data. */
(function(root){
  function verify(record, renderer){
    if(record.art.length !== 441 || record.transactions.length !== 463) throw Error('Unexpected reference dimensions.');
    const txs=record.transactions.map(tx=>({...tx,vsize:Math.ceil(tx.weight/4)}));
    const layout=renderer.layout(txs);
    let matches=0, links=0;
    const tiles=txs.slice(1).map((tx,i)=>{
      const row=Math.floor(i/22), column=i%22;
      const index=(20-row)*21+column;
      const square=layout.squares[i+1];
      if(column<21 && renderer.level(square.rate)===parseInt(record.art[index],36)) matches++;
      if(column>0 && column<21 && tx.parents.includes(txs[i].id)) links++;
      return {...square,tx,row,column};
    });
    return {matches,links,tiles};
  }
  if(typeof module==='object') module.exports=verify;
  else root.verifyGlyph=verify;
})(typeof window==='object'?window:globalThis);
