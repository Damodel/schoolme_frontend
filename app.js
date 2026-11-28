// Uses the local server when the page is opened locally,
// otherwise the deployed render.com server.
// TODO: replace with your real render.com URL after deploying.
const RENDER_URL = 'https://YOUR-APP-NAME.onrender.com';
const isLocal = ['localhost', '127.0.0.1', ''].includes(window.location.hostname);
const API_URL = isLocal ? 'http://localhost:3000' : RENDER_URL;

const { createApp } = Vue;

// The login token is kept in localStorage so you stay logged in after a refresh.
// try/catch because some browsers (e.g. private mode) block localStorage.
const TOKEN_KEY = 'brightpath_token';
function loadToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}
function saveToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (e) { /* ignore */ }
}

createApp({
  data() {
    return {
      siteName: 'Brightpath',
      lessons: [],
      sortAttribute: 'topic', // which field to sort on
      sortOrder: 'asc',       // 'asc' or 'desc'

      // Cart: one entry per lesson -> { lessonId, topic, location, price, quantity }
      cart: [],
      page: 'lessons',        // which page is shown: 'lessons', 'cart', 'account' or 'orders'

      // Checkout form
      name: '',
      phone: '',
      orderMessage: '',       // confirmation (or error) shown after checkout

      // Search (challenge) - results come from the back-end
      searchText: '',
      isSearching: false,     // true while waiting for GET /search (shows the loader)
      searchTimer: null,      // used to wait until the user stops typing
      searchRequest: 0,       // number of the latest search, so old replies are ignored

      // Teachers (challenge)
      teachers: [],
      selectedTeacherId: '',  // '' = show all lessons

      // Accounts (optional - guests can still check out)
      user: null,             // the logged-in user { _id, name, email }, or null for guests
      token: loadToken(),     // session token from the server, kept in localStorage
      authMode: 'login',      // 'login' or 'register' form
      authName: '',
      authEmail: '',
      authPassword: '',
      authError: '',
      authBusy: false,        // true while waiting for the server
      showPassword: false,    // eye icon: show the password as text

      // Pop-up notification (toast) shown in the corner for a few seconds
      toast: null,            // { message, type } where type is 'success' or 'info'
      toastTimer: null,
      myOrders: [],
      ordersLoading: false,
    };
  },

  methods: {
    // ---------- Loading lessons ----------

    // GET /lessons, or GET /search?q=... when there is search text.
    // If scrollToResults is true, the page scrolls down to the results when done.
    loadLessons(scrollToResults = false) {
      const isSearch = this.searchText.trim() !== '';
      const url = isSearch
        ? `${API_URL}/search?q=${encodeURIComponent(this.searchText.trim())}`
        : `${API_URL}/lessons`;

      // Give this request a number. If the user types again before it
      // finishes, a newer request starts and this reply will be ignored.
      const requestNumber = ++this.searchRequest;
      this.isSearching = isSearch;

      fetch(url)
        .then((response) => response.json())
        .then((data) => {
          if (requestNumber !== this.searchRequest) return; // an old reply - ignore it

          // The server doesn't know about the cart yet, so take away the
          // spaces that are already in the cart from what the server says.
          data.forEach((lesson) => {
            const item = this.findCartItem(lesson._id);
            if (item) lesson.space -= item.quantity;
          });
          this.lessons = data;

          // $nextTick waits until Vue has drawn the new results, then we scroll
          if (scrollToResults) {
            this.$nextTick(() => {
              this.$refs.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
          }
        })
        .catch((err) => console.error('Error loading lessons:', err))
        .finally(() => {
          // Hide the loader, but only if no newer search has started
          if (requestNumber === this.searchRequest) this.isSearching = false;
        });
    },

    // Search button / Enter key: search now and scroll to the results
    runSearch() {
      clearTimeout(this.searchTimer);
      this.loadLessons(true);
    },

    loadTeachers() {
      fetch(`${API_URL}/teachers`)
        .then((response) => response.json())
        .then((data) => {
          this.teachers = data;
        })
        .catch((err) => console.error('Error loading teachers:', err));
    },

    // Full URL of a lesson's image on the back-end
    imageUrl(lesson) {
      return `${API_URL}/images/${lesson.image}`;
    },

    // Picks one of 6 colour themes (theme-0 ... theme-5 in style.css)
    // from the subject name, so the same subject always gets the same colour.
    cardTheme(lesson) {
      let sum = 0;
      for (const char of lesson.topic) sum += char.charCodeAt(0);
      return 'theme-' + (sum % 6);
    },

    // ---------- Cart ----------

    findCartItem(lessonId) {
      return this.cart.find((item) => item.lessonId === lessonId);
    },

    // Adds ONE space of a lesson to the cart
    addToCart(lesson) {
      if (lesson.space <= 0) return; // safety check (button is disabled anyway)

      lesson.space--;

      const item = this.findCartItem(lesson._id);
      if (item) {
        item.quantity++;
        item.spaceLeft = lesson.space;
      } else {
        this.cart.push({
          lessonId: lesson._id,
          topic: lesson.topic,
          location: lesson.location,
          price: lesson.price,
          icon: lesson.icon,
          quantity: 1,
          spaceLeft: lesson.space, // spaces left after this cart (used for the PUT)
        });
      }
    },

    // Removes ONE space from the cart and gives it back to the lesson list
    removeFromCart(item) {
      const lesson = this.lessons.find((l) => l._id === item.lessonId);
      if (lesson) lesson.space++;

      item.quantity--;
      item.spaceLeft++;
      if (item.quantity === 0) {
        this.cart = this.cart.filter((i) => i !== item);
      }

      // If the cart is now empty, go back to the lessons page
      if (this.cart.length === 0) this.page = 'lessons';
    },

    // Cart button: opens the cart page, or goes back to lessons if already there
    toggleCart() {
      this.page = this.page === 'cart' ? 'lessons' : 'cart';
      this.orderMessage = '';
    },

    // ---------- Accounts ----------

    // Headers for fetch: adds "Authorization: Bearer <token>" when logged in
    authHeaders(extra = {}) {
      return this.token ? { ...extra, Authorization: `Bearer ${this.token}` } : extra;
    },

    // Shows a pop-up message that disappears by itself after 3 seconds
    notify(message, type = 'success') {
      clearTimeout(this.toastTimer);
      this.toast = { message, type };
      this.toastTimer = setTimeout(() => {
        this.toast = null;
      }, 3000);
    },

    openAccount(mode) {
      this.authMode = mode;
      this.clearAuthForm();
      this.page = 'account';
    },

    // Empties the log in / sign up form
    clearAuthForm() {
      this.authName = '';
      this.authEmail = '';
      this.authPassword = '';
      this.authError = '';
      this.showPassword = false;
    },

    // Called after a successful login/register, or when the page loads
    setUser(user, token) {
      this.user = user;
      if (token) {
        this.token = token;
        saveToken(token);
      }
      if (!this.name) this.name = user.name; // pre-fill the checkout name
    },

    clearUser() {
      this.user = null;
      this.token = '';
      this.myOrders = [];
      saveToken('');
    },

    // POST /auth/login or /auth/register
    submitAuth() {
      if (!this.canSubmitAuth) return;
      const isRegister = this.authMode === 'register';
      const body = { email: this.authEmail.trim(), password: this.authPassword };
      if (isRegister) body.name = this.authName.trim();

      this.authBusy = true;
      this.authError = '';

      fetch(`${API_URL}/auth/${isRegister ? 'register' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
        // Read the JSON either way, so we can show the server's error message
        .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
        .then(({ ok, data }) => {
          if (!ok) throw new Error(data.error || 'Something went wrong');

          if (isRegister) {
            // Signed up: clear the form and send them to the Log in tab
            this.openAccount('login');
            this.notify('Account created! Please log in.');
            return;
          }

          // Logged in: save the user, clear the form, and go back to the
          // basket if there's something in it, otherwise to the lessons
          this.setUser(data.user, data.token);
          this.clearAuthForm();
          this.page = this.cart.length > 0 ? 'cart' : 'lessons';
          this.notify(`Welcome back, ${data.user.name}!`);
        })
        .catch((err) => {
          this.authError = err.message;
        })
        .finally(() => {
          this.authBusy = false;
        });
    },

    // GET /auth/me - checks the saved token is still valid when the page loads
    loadMe() {
      if (!this.token) return;
      fetch(`${API_URL}/auth/me`, { headers: this.authHeaders() })
        .then((response) => {
          if (!response.ok) throw new Error('Session expired');
          return response.json();
        })
        .then((user) => this.setUser(user))
        .catch(() => this.clearUser());
    },

    // POST /auth/logout - the server deletes the session
    logout() {
      fetch(`${API_URL}/auth/logout`, { method: 'POST', headers: this.authHeaders() })
        .catch((err) => console.error(err))
        .finally(() => {
          this.clearUser();
          this.name = ''; // don't leave their name in the checkout form
          if (this.page === 'orders') this.page = 'lessons';
          this.notify('You have been logged out.', 'info');
        });
    },

    // GET /my/orders - the logged-in user's past orders
    openOrders() {
      this.page = 'orders';
      this.ordersLoading = true;
      fetch(`${API_URL}/my/orders`, { headers: this.authHeaders() })
        .then((response) => {
          if (response.status === 401) {
            this.clearUser();
            throw new Error('Please log in again');
          }
          return response.json();
        })
        .then((orders) => {
          this.myOrders = orders;
        })
        .catch((err) => {
          console.error(err);
          if (!this.user) this.openAccount('login');
        })
        .finally(() => {
          this.ordersLoading = false;
        });
    },

    orderTotal(order) {
      return order.items.reduce((total, item) => total + item.price * item.spaces, 0);
    },

    formatDate(date) {
      return new Date(date).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    },

    // ---------- Checkout ----------

    checkout() {
      if (!this.canCheckout) return;

      const order = {
        name: this.name.trim(),
        phone: this.phone.trim(),
        lessonIDs: this.cart.map((item) => item.lessonId),
        spaces: this.cart.map((item) => item.quantity), // spaces[i] belongs to lessonIDs[i]
      };

      // 1) POST the new order
      // If logged in, the token is sent too, so the order is linked to the account
      fetch(`${API_URL}/orders`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(order),
      })
        .then((response) => {
          if (!response.ok) throw new Error('Order could not be saved');
          return response.json();
        })
        // 2) PUT the new number of spaces for every lesson in the cart
        .then(() => {
          const updates = this.cart.map((item) => {
            // The lesson may be hidden by the current search, so fall back to the cart's copy
            const lesson = this.lessons.find((l) => l._id === item.lessonId);
            const space = lesson ? lesson.space : item.spaceLeft;
            return fetch(`${API_URL}/lessons/${item.lessonId}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ space }), // set to an exact number
            });
          });
          return Promise.all(updates); // wait for all PUTs to finish
        })
        // 3) Show confirmation and reset the cart/form
        .then(() => {
          this.orderMessage = `Thank you ${order.name}, your order has been submitted!`;
          this.cart = [];
          this.name = '';
          this.phone = '';
        })
        .catch((err) => {
          console.error(err);
          this.orderMessage = 'Sorry, something went wrong. Please try again.';
        });
    },
  },

  computed: {
    // Returns a sorted COPY of lessons; re-runs automatically when
    // lessons, sortAttribute or sortOrder change.
    sortedLessons() {
      const attr = this.sortAttribute;
      const direction = this.sortOrder === 'asc' ? 1 : -1;

      return [...this.lessons].sort((a, b) => {
        if (a[attr] > b[attr]) return 1 * direction;
        if (a[attr] < b[attr]) return -1 * direction;
        return 0;
      });
    },

    // Sorted lessons, filtered by the chosen teacher (if any)
    visibleLessons() {
      if (!this.selectedTeacherId) return this.sortedLessons;

      const teacher = this.teachers.find((t) => t._id === this.selectedTeacherId);
      if (!teacher) return this.sortedLessons;

      return this.sortedLessons.filter((lesson) => teacher.lessonIDs.includes(lesson._id));
    },

    // Total number of spaces in the cart (shown on the cart button)
    cartCount() {
      return this.cart.reduce((total, item) => total + item.quantity, 0);
    },

    cartTotal() {
      return this.cart.reduce((total, item) => total + item.price * item.quantity, 0);
    },

    // Name: letters (and spaces) only. Phone: digits only.
    isNameValid() {
      return /^[A-Za-z\s]+$/.test(this.name.trim());
    },
    isPhoneValid() {
      return /^\d+$/.test(this.phone.trim());
    },
    canCheckout() {
      return this.isNameValid && this.isPhoneValid && this.cart.length > 0;
    },

    // Login / register form checks (the server checks again)
    isAuthNameValid() {
      return /^[A-Za-z\s]+$/.test(this.authName.trim());
    },
    isEmailValid() {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.authEmail.trim());
    },
    canSubmitAuth() {
      const nameOk = this.authMode === 'login' || this.isAuthNameValid;
      return nameOk && this.isEmailValid && this.authPassword.length >= 6 && !this.authBusy;
    },
  },

  watch: {
    // While typing: wait until the user pauses for 500ms, then search
    // and scroll to the results. Clearing the box shows all lessons again.
    searchText() {
      clearTimeout(this.searchTimer);

      if (this.searchText.trim() === '') {
        this.loadLessons();
        return;
      }

      this.isSearching = true; // show the loader straight away
      this.searchTimer = setTimeout(() => this.loadLessons(true), 500);
    },
  },

  mounted() {
    this.loadLessons();
    this.loadTeachers();
    this.loadMe(); // log back in automatically if a token was saved
  },
}).mount('#app');
