/* MoodCheck demo app
   Default storage: this browser (localStorage).
   Optional cloud sync: configure Supabase URL + anon public key in the Database dialog.
*/
const STORAGE_KEY = "moodcheck_entries_v1";
const MOODS = {
  Happy: "😊", Calm: "😌", Okay: "😐",
  Tired: "😴", Sad: "🥺", Anxious: "😟"
};
let entries = [];
let selectedMood = "Happy";
let calendarDate = new Date();
let supabaseClient = null;
let currentUser = null;

const $ = (id) => document.getElementById(id);
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, ch => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[ch]));

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}
function setMessage(message, error=false) {
  $("formMessage").textContent = message;
  $("formMessage").style.color = error ? "#b65b72" : "";
}
function localLoad() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); }
  catch { return []; }
}
function localSave() { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries)); }

function setSelectedMood(mood) {
  selectedMood = mood;
  document.querySelectorAll(".mood-option").forEach(btn => {
    btn.classList.toggle("selected", btn.dataset.mood === mood);
  });
}
function resetForm() {
  $("entryId").value = "";
  $("entryTitle").value = "";
  $("entryContent").value = "";
  $("entryDate").value = todayISO();
  $("charCount").textContent = "0";
  $("saveEntryBtn").textContent = "Save my journal ♡";
  $("cancelEditBtn").classList.add("hidden");
  setSelectedMood("Happy");
  setMessage("");
}
function normalizeRow(row) {
  return {
    id: row.id,
    mood: row.mood,
    date: row.entry_date || row.date,
    title: row.title,
    content: row.content,
    created_at: row.created_at || new Date().toISOString()
  };
}
async function persistEntry(entry, isUpdate) {
  if (supabaseClient && currentUser) {
    const row = {
      user_id: currentUser.id,
      mood: entry.mood,
      entry_date: entry.date,
      title: entry.title,
      content: entry.content
    };
    const result = isUpdate
      ? await supabaseClient.from("mood_entries").update(row).eq("id", entry.id).eq("user_id", currentUser.id)
      : await supabaseClient.from("mood_entries").insert(row);
    if (result.error) throw result.error;
    await loadCloudEntries();
  } else {
    if (isUpdate) entries = entries.map(item => item.id === entry.id ? entry : item);
    else entries.unshift(entry);
    localSave();
  }
}
async function removeEntry(id) {
  if (!confirm("Delete this journal entry?")) return;
  try {
    if (supabaseClient && currentUser) {
      const { error } = await supabaseClient.from("mood_entries").delete().eq("id", id).eq("user_id", currentUser.id);
      if (error) throw error;
      await loadCloudEntries();
    } else {
      entries = entries.filter(item => item.id !== id);
      localSave();
    }
    renderAll();
    showToast("Journal entry deleted.");
  } catch (error) { showToast("Could not delete: " + error.message); }
}
function editEntry(id) {
  const entry = entries.find(item => String(item.id) === String(id));
  if (!entry) return;
  $("entryId").value = entry.id;
  $("entryTitle").value = entry.title;
  $("entryContent").value = entry.content;
  $("entryDate").value = entry.date;
  $("charCount").textContent = entry.content.length;
  $("saveEntryBtn").textContent = "Update my journal ♡";
  $("cancelEditBtn").classList.remove("hidden");
  setSelectedMood(entry.mood);
  $("journal").scrollIntoView({behavior:"smooth"});
}
function renderEntries() {
  const query = $("searchInput").value.trim().toLowerCase();
  const filter = $("moodFilter").value;
  const list = $("entriesList");
  list.replaceChildren();
  const filtered = [...entries].sort((a,b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)))
    .filter(entry => (filter === "All" || entry.mood === filter) &&
      `${entry.title} ${entry.content} ${entry.mood} ${entry.date}`.toLowerCase().includes(query));
  $("entryCount").textContent = `${filtered.length} ${filtered.length === 1 ? "entry" : "entries"}`;
  $("emptyState").classList.toggle("hidden", filtered.length > 0);
  filtered.forEach(entry => {
    const card = document.createElement("article");
    card.className = "entry-card";
    const meta = document.createElement("div"); meta.className = "entry-meta";
    const date = document.createElement("span"); date.textContent = new Date(`${entry.date}T12:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
    const mood = document.createElement("span"); mood.className = "entry-mood"; mood.textContent = `${MOODS[entry.mood] || "♡"} ${entry.mood}`;
    meta.append(date,mood);
    const title = document.createElement("h3"); title.textContent = entry.title;
    const content = document.createElement("p"); content.textContent = entry.content;
    const actions = document.createElement("div"); actions.className = "entry-actions";
    const edit = document.createElement("button"); edit.type = "button"; edit.textContent = "Edit"; edit.addEventListener("click",()=>editEntry(entry.id));
    const del = document.createElement("button"); del.type = "button"; del.textContent = "Delete"; del.addEventListener("click",()=>removeEntry(entry.id));
    actions.append(edit,del);
    card.append(meta,title,content,actions);
    list.append(card);
  });
}
function renderDashboard() {
  $("totalEntries").textContent = entries.length;
  const days = [];
  const now = new Date();
  for (let i=6;i>=0;i--) {
    const d = new Date(now.getFullYear(),now.getMonth(),now.getDate()-i);
    const iso = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    days.push({iso,label:d.toLocaleDateString("en-US",{weekday:"short"})});
  }
  const weekly = entries.filter(entry => days.some(day => day.iso === entry.date));
  $("weeklyEntries").textContent = weekly.length;
  const countsByMood = {};
  weekly.forEach(entry => countsByMood[entry.mood] = (countsByMood[entry.mood] || 0)+1);
  const favorite = Object.entries(countsByMood).sort((a,b)=>b[1]-a[1])[0];
  $("favoriteMood").textContent = favorite ? `${MOODS[favorite[0]] || ""} ${favorite[0]}` : "—";
  const chart = $("weeklyChart");
  chart.replaceChildren();
  const counts = days.map(day => entries.filter(entry=>entry.date===day.iso).length);
  const max = Math.max(...counts,1);
  days.forEach((day,index) => {
    const col = document.createElement("div"); col.className="chart-column";
    const val = document.createElement("span"); val.className="chart-value"; val.textContent=counts[index];
    const wrap = document.createElement("div"); wrap.className="chart-bar-wrap";
    const bar = document.createElement("div"); bar.className="chart-bar";
    bar.style.height = `${counts[index] === 0 ? 5 : Math.max(9, counts[index]/max*94)}px`;
    bar.title = `${counts[index]} entries`;
    const label = document.createElement("span"); label.className="chart-day"; label.textContent=day.label;
    wrap.append(bar); col.append(val,wrap,label); chart.append(col);
  });
}
function renderCalendar() {
  const year=calendarDate.getFullYear(), month=calendarDate.getMonth();
  $("monthLabel").textContent=calendarDate.toLocaleDateString("en-US",{month:"long",year:"numeric"});
  const grid=$("calendarGrid"); grid.replaceChildren();
  ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].forEach(day=>{
    const el=document.createElement("div");el.className="calendar-day-name";el.textContent=day;grid.append(el);
  });
  const first=new Date(year,month,1).getDay(), total=new Date(year,month+1,0).getDate();
  for(let i=0;i<first;i++){const blank=document.createElement("div");blank.className="calendar-day blank";grid.append(blank);}
  for(let day=1;day<=total;day++){
    const iso=`${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
    const dayEntries=entries.filter(e=>e.date===iso);
    const btn=document.createElement("button");btn.type="button";btn.className="calendar-day";
    if(dayEntries.length)btn.classList.add("has-entry");
    if(iso===todayISO())btn.classList.add("today");
    const number=document.createElement("span");number.textContent=day;btn.append(number);
    if(dayEntries.length){const dot=document.createElement("i");dot.className="dot";btn.append(dot);}
    btn.addEventListener("click",()=>{
      $("calendarDetail").textContent=dayEntries.length
        ? `${iso}: ${dayEntries.map(e=>`${MOODS[e.mood]||""} ${e.title}`).join(" • ")}`
        : `${iso}: No journal entry saved.`;
    });
    grid.append(btn);
  }
}
function renderAll(){renderEntries();renderDashboard();renderCalendar();}
async function loadCloudEntries() {
  const {data,error}=await supabaseClient.from("mood_entries").select("*").order("entry_date",{ascending:false});
  if(error)throw error;
  entries=(data||[]).map(normalizeRow);
  renderAll();
}
async function connectSupabase() {
  const url=$("supabaseUrl").value.trim(), key=$("supabaseKey").value.trim();
  const email=$("supabaseEmail").value.trim(), password=$("supabasePassword").value;
  if(!url||!key||!email||!password){$("dbMessage").textContent="Please complete all fields.";return;}
  if(!window.supabase){$("dbMessage").textContent="Could not load Supabase library. Check your internet connection.";return;}
  try{
    supabaseClient=window.supabase.createClient(url,key);
    let auth=await supabaseClient.auth.signInWithPassword({email,password});
    if(auth.error && auth.error.message.toLowerCase().includes("invalid login")){
      auth=await supabaseClient.auth.signUp({email,password});
    }
    if(auth.error)throw auth.error;
    currentUser=auth.data.user;
    if(!currentUser)throw new Error("Check your email to confirm your account, then sign in.");
    await loadCloudEntries();
    $("accountDialog").close();
    $("accountBtn").textContent="Database: Supabase";
    showToast("Connected to Supabase.");
  }catch(error){$("dbMessage").textContent=error.message;}
}
function exportData(){
  const blob=new Blob([JSON.stringify(entries,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download="moodcheck-journal-backup.json";a.click();
  URL.revokeObjectURL(url);showToast("Journal backup downloaded.");
}
$("moodPicker").addEventListener("click",event=>{
  const btn=event.target.closest(".mood-option");
  if(btn)setSelectedMood(btn.dataset.mood);
});
$("journalForm").addEventListener("submit",async event=>{
  event.preventDefault();
  const title=$("entryTitle").value.trim(),content=$("entryContent").value.trim(),date=$("entryDate").value;
  if(!title||!content||!date){setMessage("Please complete the title, date, and journal.",true);return;}
  const id=$("entryId").value;
  const entry={id:id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),mood:selectedMood,date,title,content,created_at:new Date().toISOString()};
  try{
    await persistEntry(entry,Boolean(id));
    renderAll();resetForm();showToast(id?"Journal updated ♡":"Journal saved ♡");
  }catch(error){setMessage("Could not save: "+error.message,true);}
});
$("cancelEditBtn").addEventListener("click",resetForm);
$("entryContent").addEventListener("input",()=> $("charCount").textContent=$("entryContent").value.length);
$("searchInput").addEventListener("input",renderEntries);
$("moodFilter").addEventListener("change",renderEntries);
$("prevMonth").addEventListener("click",()=>{calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()-1,1);renderCalendar();});
$("nextMonth").addEventListener("click",()=>{calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()+1,1);renderCalendar();});
$("exportBtn").addEventListener("click",exportData);
$("accountBtn").addEventListener("click",()=> $("accountDialog").showModal());
$("connectBtn").addEventListener("click",connectSupabase);
$("localModeBtn").addEventListener("click",()=>{$("accountDialog").close();showToast("Using local browser storage.");});
$("entryDate").value=todayISO();
entries=localLoad();
renderAll();
