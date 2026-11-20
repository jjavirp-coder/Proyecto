// Menú móvil
(function(){
  var btn=document.querySelector('.menu-toggle');
  var menu=document.getElementById('menu');
  if(btn&&menu){
    btn.addEventListener('click',function(){
      var open=menu.classList.toggle('open');
      btn.setAttribute('aria-expanded',open?'true':'false');
    });
  }
  // Pestañas del programa
  var tabs=document.querySelectorAll('.tab');
  tabs.forEach(function(tab){
    tab.addEventListener('click',function(){
      tabs.forEach(function(t){t.setAttribute('aria-selected','false')});
      document.querySelectorAll('.day').forEach(function(d){d.classList.remove('active')});
      tab.setAttribute('aria-selected','true');
      var panel=document.getElementById(tab.getAttribute('aria-controls'));
      if(panel)panel.classList.add('active');
    });
  });
  var y=document.getElementById('year');
  if(y)y.textContent=new Date().getFullYear()>2027?new Date().getFullYear():2027;
})();
