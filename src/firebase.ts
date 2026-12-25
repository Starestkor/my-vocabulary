import { initializeApp } from "firebase/app";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyCcPiktnnBq-UTSk7t-3JcY-3oDZxm9Coo",
  authDomain: "my-vocabulary-bb9db.firebaseapp.com",
  projectId: "my-vocabulary-bb9db",
  storageBucket: "my-vocabulary-bb9db.firebasestorage.app",
  messagingSenderId: "209162233492",
  appId: "1:209162233492:web:b078398b6d1c3dfdfd6b681",
};

const app = initializeApp(firebaseConfig);

export const storage = getStorage(app);